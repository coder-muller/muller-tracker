/* oxlint-disable eslint/no-await-in-loop -- the steps of the flows run in order on purpose */
import { generateKeyPairSync } from "node:crypto"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { eq } from "drizzle-orm"
import postgres from "postgres"

import { app } from "../app"
import type { WireAuditEntry } from "../audit/shared"
import { getDb } from "../db"
import {
  githubApp,
  githubConnections,
  githubInstallations,
  tasks,
  users,
} from "../db/schema"
import { getEnv } from "../env"
import { REALTIME_CHANNEL } from "../realtime/constants"
import { parseNotification } from "../realtime/message"
import {
  addTestMember,
  createTestWorkspace,
  read,
  removeTestMembers,
  type TestMember,
  type TestWorkspace,
} from "../tasks/integration-support"
import type { TaskDetail, WireProject } from "../tasks/shared"
import { userToken } from "./connection"
import { decryptSecret } from "./crypto"
import { GithubUnavailableError, setGithubTransport } from "./http"
import { clearInstallationTokens } from "./installation"
import type {
  GithubAccountState,
  GithubAdminState,
  GithubManifestStart,
  PrStatusResponse,
  WorkspaceGithub,
} from "./shared"
import { clearPrCache } from "./status"
import { claimTask, linkPr, submitForReview } from "../tasks/service"

/**
 * The GitHub App end to end through the real routes and database, with a
 * fake GitHub in place of the network: the manifest flow, a person's
 * connection, installing on a workspace, a pull request's status and the
 * merge itself.
 */

// ---------------------------------------------------------------------------
// A fake GitHub
// ---------------------------------------------------------------------------

const { privateKey: PEM } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
})

// Random per run: an installation belongs to one workspace of the shared dev database.
const INSTALLATION_ID = 1_000_000 + Math.floor(Math.random() * 1_000_000_000)
const GITHUB_USER = {
  id: 777,
  login: "octo-dev",
  avatar_url: "https://a/b.png",
}

type FakePr = {
  head: string
  state?: "open" | "closed"
  draft?: boolean
  merged?: boolean
  mergeable?: boolean | null
  /** [name, status, conclusion] */
  runs?: [string, string, string | null][]
  /** What the merge endpoint answers: status and body. */
  merge?: { status: number; body: unknown }
  flags?: { merge: boolean; squash: boolean; rebase: boolean }
  /** The commit a merged PR landed as. */
  mergeCommit?: string
  /** The merge call is cut off: the PR lands (when `landsOnDrop`) but no answer comes back. */
  dropMerge?: { landsOnDrop: boolean }
  /** The read of the pull request is throttled (403 with rate-limit headers). */
  throttled?: boolean
}

const github = {
  prs: new Map<number, FakePr>(),
  calls: [] as { method: string; path: string; auth: string; body: unknown }[],
  /** Installations the person's token can see. */
  visible: [INSTALLATION_ID],
  userTokenCounter: 0,
  refreshWorks: true,
  /** How the token endpoint answers a refresh: as it should, or in trouble. */
  refreshMode: "ok" as "ok" | "down" | "drop" | "no_rotation",
  visibleToken: "",
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

async function fakeGithub(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const auth = request.headers.get("authorization") ?? ""
  const text = await request.text()
  const body: unknown = text ? JSON.parse(text) : null
  github.calls.push({ method: request.method, path, auth, body })

  if (path.startsWith("/app-manifests/")) {
    return json({
      id: 99,
      slug: "muller-tracker-test",
      owner: { login: "octo-dev", type: "User" },
      html_url: "https://github.com/apps/muller-tracker-test",
      client_id: "Iv1.testclient",
      client_secret: "client-secret-plain",
      pem: PEM,
      webhook_secret: "webhook-plain",
    })
  }
  if (path === "/login/oauth/access_token") {
    if (text.includes("refresh_token") && !github.refreshWorks) {
      return json({ error: "bad_refresh_token" })
    }
    if (text.includes("refresh_token") && github.refreshMode === "down") {
      return json({ error: "server_error" }, 503)
    }
    if (text.includes("refresh_token") && github.refreshMode === "drop") {
      throw new Error("socket closed")
    }
    if (
      text.includes("refresh_token") &&
      github.refreshMode === "no_rotation"
    ) {
      github.userTokenCounter += 1
      return json({
        access_token: `ghu_token_${github.userTokenCounter}`,
        expires_in: 28800,
        token_type: "bearer",
      })
    }
    github.userTokenCounter += 1
    return json({
      access_token: `ghu_token_${github.userTokenCounter}`,
      expires_in: 28800,
      refresh_token: `ghr_refresh_${github.userTokenCounter}`,
      refresh_token_expires_in: 15811200,
      token_type: "bearer",
    })
  }
  if (path === "/user") return json(GITHUB_USER)
  if (path === "/user/installations") {
    return json({
      installations: github.visible.map((id) => ({
        id,
        account: { login: "acme", type: "Organization" },
        repository_selection: "selected",
      })),
    })
  }
  if (path === `/app/installations/${INSTALLATION_ID}/access_tokens`) {
    return json(
      {
        token: "ghs_installation",
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      },
      201
    )
  }
  const pull = /^\/repos\/acme\/app\/pulls\/(\d+)(\/merge)?$/.exec(path)
  if (pull?.[1]) {
    const fake = github.prs.get(Number(pull[1]))
    if (!fake) return json({ message: "Not Found" }, 404)
    if (pull[2]) {
      if (fake.dropMerge) {
        if (fake.dropMerge.landsOnDrop) {
          fake.merged = true
          fake.state = "closed"
          fake.mergeCommit = "droppedmerge99"
        }
        throw new Error("socket hang up")
      }
      const answer = fake.merge ?? {
        status: 200,
        body: { sha: "mergecommit1234567", merged: true, message: "ok" },
      }
      return json(answer.body, answer.status)
    }
    if (fake.throttled) {
      return new Response(
        JSON.stringify({ message: "API rate limit exceeded" }),
        {
          status: 403,
          headers: {
            "content-type": "application/json",
            "x-ratelimit-remaining": "0",
          },
        }
      )
    }
    const flags = fake.flags ?? { merge: true, squash: true, rebase: true }
    return json({
      title: `PR ${pull[1]}`,
      state: fake.state ?? "open",
      draft: fake.draft ?? false,
      merged: fake.merged ?? false,
      merge_commit_sha: fake.mergeCommit ?? null,
      mergeable: fake.mergeable === undefined ? true : fake.mergeable,
      additions: 12,
      deletions: 3,
      head: { sha: fake.head, ref: "feat/thing" },
      base: {
        ref: "main",
        repo: {
          allow_merge_commit: flags.merge,
          allow_squash_merge: flags.squash,
          allow_rebase_merge: flags.rebase,
        },
      },
    })
  }
  const runs = /^\/repos\/acme\/app\/commits\/([^/]+)\/check-runs$/.exec(path)
  if (runs?.[1]) {
    const fake = [...github.prs.values()].find((pr) => pr.head === runs[1])
    return json({
      check_runs: (fake?.runs ?? []).map(([name, status, conclusion]) => ({
        name,
        status,
        conclusion,
        started_at: "2026-01-01T00:00:00Z",
        completed_at: "2026-01-01T00:00:10Z",
        html_url: `https://github.com/acme/app/runs/${name}`,
      })),
    })
  }
  if (/^\/repos\/acme\/app\/commits\/[^/]+\/status$/.test(path)) {
    return json({ statuses: [] })
  }
  if (path.startsWith("/applications/")) return json({}, 204)
  return json({ message: "Not Found" }, 404)
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

let ws: TestWorkspace
/** A member who may merge, with GitHub never connected. */
let merger: TestMember
/** A member who may not merge. */
let plain: TestMember
/** Creates the tasks: writes are capped per person, so the many a run makes are spread. */
let maker: TestMember
/** A member limited to a project other than the task's. */
let scoped: TestMember
let project: WireProject
let otherProject: WireProject
/** What the shared dev database held, put back at the end. */
let savedApp: typeof githubApp.$inferSelect | undefined
let listener: ReturnType<typeof postgres>
const heard: NonNullable<ReturnType<typeof parseNotification>>[] = []

let nextPr = 100

beforeAll(async () => {
  const db = getDb()
  // The table holds one row for the whole platform: set it aside while the tests use it.
  ;[savedApp] = await db.select().from(githubApp)
  await db.delete(githubApp)
  setGithubTransport(fakeGithub)

  ws = await createTestWorkspace("gh")
  await db.update(users).set({ role: "admin" }).where(eq(users.id, ws.userId))
  const created = await ws.call("POST", "/workspaces/projects", {
    name: "Merge Project",
    key: "MRG",
  })
  project = (await read<{ project: WireProject }>(created)).project
  const other = await ws.call("POST", "/workspaces/projects", {
    name: "Hidden Project",
    key: "HID",
  })
  otherProject = (await read<{ project: WireProject }>(other)).project

  merger = await addTestMember(ws, "merger", {
    permissions: { task: ["merge"] },
  })
  plain = await addTestMember(ws, "plain", { permissions: {} })
  maker = await addTestMember(ws, "maker", { full: true })
  scoped = await addTestMember(ws, "scoped", {
    permissions: { task: ["merge"] },
    projectIds: [otherProject.id],
  })

  listener = postgres(getEnv().DATABASE_URL, { max: 1 })
  await listener.listen(REALTIME_CHANNEL, (payload) => {
    const note = parseNotification(payload)
    if (note) heard.push(note)
  })
})

afterAll(async () => {
  setGithubTransport(null)
  clearPrCache()
  clearInstallationTokens()
  await listener.end({ timeout: 1 })
  await removeTestMembers(merger, plain, scoped, maker)
  await ws.cleanup()
  const db = getDb()
  await db.delete(githubApp)
  if (savedApp) await db.insert(githubApp).values(savedApp)
})

/** A browser navigation with the person's cookie (a redirect is not followed). */
async function navigate(cookie: string, path: string) {
  return app.request(`/api${path}`, {
    headers: { cookie, origin: "http://localhost:5173" },
    redirect: "manual",
  })
}

function reasonOf(res: Response) {
  const location = res.headers.get("location") ?? ""
  return new URL(location).searchParams.get("reason")
}

// ---------------------------------------------------------------------------
// The platform's app
// ---------------------------------------------------------------------------

describe("the platform's app (manifest flow)", () => {
  test("starts empty and only a platform admin sees it", async () => {
    const mine = await ws.call("GET", "/admin/github")
    expect(mine.status).toBe(200)
    expect((await read<GithubAdminState>(mine)).app).toBeNull()
    expect((await merger.call("GET", "/admin/github")).status).toBe(404)
    expect(
      (await merger.call("POST", "/admin/github/manifest", {})).status
    ).toBe(404)
  })

  let start: GithubManifestStart

  test("the manifest carries the callbacks and the state is in the action", async () => {
    const res = await ws.call("POST", "/admin/github/manifest", {
      org: "my-org",
    })
    expect(res.status).toBe(200)
    start = await read<GithubManifestStart>(res)
    expect(start.action).toStartWith(
      "https://github.com/organizations/my-org/settings/apps/new?state="
    )
    expect(start.action).toContain(encodeURIComponent(start.state))
    expect(start.manifest.redirect_url).toBe(
      `${getEnv().BETTER_AUTH_URL.replace(/\/+$/, "")}/api/github/manifest/callback`
    )
    const bad = await ws.call("POST", "/admin/github/manifest", { org: "a/b" })
    expect(bad.status).toBe(400)
  })

  test("a bad or foreign state stores nothing", async () => {
    const forged = await navigate(
      ws.cookie,
      "/github/manifest/callback?code=c1&state=nope"
    )
    expect(forged.status).toBe(302)
    expect(reasonOf(forged)).toBe("state_invalid")
    // A non-admin cannot finish it even with a state of their own.
    const notAdmin = await navigate(
      merger.cookie,
      `/github/manifest/callback?code=c1&state=${encodeURIComponent(start.state)}`
    )
    expect(reasonOf(notAdmin)).toBe("not_found")
    expect(await getDb().select().from(githubApp)).toHaveLength(0)
  })

  test("the callback converts the code and stores the secrets encrypted", async () => {
    const res = await navigate(
      ws.cookie,
      `/github/manifest/callback?code=onetime&state=${encodeURIComponent(start.state)}`
    )
    expect(res.status).toBe(302)
    const location = new URL(res.headers.get("location") ?? "")
    expect(location.pathname).toBe("/admin")
    expect(location.searchParams.get("github")).toBe("configured")

    const [row] = await getDb().select().from(githubApp)
    expect(row).toMatchObject({
      appId: 99,
      slug: "muller-tracker-test",
      ownerLogin: "octo-dev",
      clientId: "Iv1.testclient",
    })
    for (const stored of [
      row?.clientSecretEnc,
      row?.privateKeyEnc,
      row?.webhookSecretEnc,
    ]) {
      expect(stored).toStartWith("v1.")
      expect(stored).not.toContain("plain")
      expect(stored).not.toContain("PRIVATE KEY")
    }
    expect(await decryptSecret(row?.clientSecretEnc ?? "", "app-secrets")).toBe(
      "client-secret-plain"
    )
    expect(await decryptSecret(row?.privateKeyEnc ?? "", "app-secrets")).toBe(
      PEM
    )
    const conversion = github.calls.find((call) =>
      call.path.startsWith("/app-manifests/onetime")
    )
    expect(conversion?.method).toBe("POST")
  })

  test("the admin reads it without secrets, and cannot create a second one", async () => {
    const res = await ws.call("GET", "/admin/github")
    const body = await res.text()
    expect(JSON.parse(body)).toMatchObject({
      app: { appId: 99, slug: "muller-tracker-test" },
    })
    expect(body).not.toContain("secret")
    expect(body).not.toContain("PRIVATE KEY")
    const again = await ws.call("POST", "/admin/github/manifest", {})
    expect(again.status).toBe(409)
    // The state of the first start cannot replace the app either.
    const replay = await navigate(
      ws.cookie,
      `/github/manifest/callback?code=other&state=${encodeURIComponent(start.state)}`
    )
    expect(reasonOf(replay)).toBe("app_already_configured")
  })
})

// ---------------------------------------------------------------------------
// A person's connection
// ---------------------------------------------------------------------------

async function connect(person: {
  cookie: string
  call: TestWorkspace["call"]
}) {
  const started = await person.call("POST", "/account/github/connect", {
    returnTo: "/account",
  })
  expect(started.status).toBe(200)
  const { url } = await read<{ url: string }>(started)
  const authorize = new URL(url)
  expect(authorize.origin + authorize.pathname).toBe(
    "https://github.com/login/oauth/authorize"
  )
  expect(authorize.searchParams.get("client_id")).toBe("Iv1.testclient")
  const state = authorize.searchParams.get("state") ?? ""
  return navigate(
    person.cookie,
    `/github/oauth/callback?code=abc&state=${encodeURIComponent(state)}`
  )
}

async function expireAccess() {
  await getDb()
    .update(githubConnections)
    .set({ accessExpiresAt: new Date(Date.now() - 1000) })
    .where(eq(githubConnections.userId, ws.userId))
}

async function storedRefresh() {
  const [row] = await getDb()
    .select()
    .from(githubConnections)
    .where(eq(githubConnections.userId, ws.userId))
  return row?.refreshTokenEnc
    ? decryptSecret(row.refreshTokenEnc, "user-tokens")
    : null
}

describe("a person's GitHub connection", () => {
  test("not connected at first, then connected with the account's data", async () => {
    const before = await read<GithubAccountState>(
      await ws.call("GET", "/account/github")
    )
    expect(before).toEqual({ appConfigured: true, connection: null })

    const done = await connect(ws)
    expect(done.status).toBe(302)
    expect(
      new URL(done.headers.get("location") ?? "").searchParams.get("github")
    ).toBe("connected")
    const after = await read<GithubAccountState>(
      await ws.call("GET", "/account/github")
    )
    expect(after.connection).toMatchObject({
      githubUserId: 777,
      login: "octo-dev",
      avatarUrl: "https://a/b.png",
    })
  })

  test("tokens are stored encrypted and never leave the server", async () => {
    const [row] = await getDb()
      .select()
      .from(githubConnections)
      .where(eq(githubConnections.userId, ws.userId))
    expect(row?.accessTokenEnc).toStartWith("v1.")
    expect(row?.accessTokenEnc).not.toContain("ghu_")
    expect(row?.refreshTokenEnc).not.toContain("ghr_")
    expect(row?.accessExpiresAt).toBeInstanceOf(Date)
    expect(row?.refreshExpiresAt).toBeInstanceOf(Date)
    const res = await ws.call("GET", "/account/github")
    expect(await res.text()).not.toContain("ghu_")
  })

  test("a state made for another person is refused", async () => {
    const started = await merger.call("POST", "/account/github/connect", {})
    const { url } = await read<{ url: string }>(started)
    const state = new URL(url).searchParams.get("state") ?? ""
    const stolen = await navigate(
      ws.cookie,
      `/github/oauth/callback?code=abc&state=${encodeURIComponent(state)}`
    )
    expect(reasonOf(stolen)).toBe("state_invalid")
  })

  test("an expiring token is renewed transparently", async () => {
    await getDb()
      .update(githubConnections)
      .set({ accessExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(githubConnections.userId, ws.userId))
    const before = github.calls.length
    const token = await userToken(ws.userId)
    expect(token).toStartWith("ghu_token_")
    const refresh = github.calls
      .slice(before)
      .find((call) => call.path === "/login/oauth/access_token")
    expect(refresh?.body).toMatchObject({ grant_type: "refresh_token" })
    // The renewed one is stored: the next call asks GitHub for nothing.
    const again = github.calls.length
    expect(await userToken(ws.userId)).toBe(token)
    expect(github.calls.length).toBe(again)
  })
})

// ---------------------------------------------------------------------------
// The workspace's installation
// ---------------------------------------------------------------------------

async function installUrlState(person: TestWorkspace | TestMember) {
  const res = await person.call("POST", "/workspaces/github/install", {})
  expect(res.status).toBe(200)
  const { url } = await read<{ url: string }>(res)
  expect(url).toStartWith(
    "https://github.com/apps/muller-tracker-test/installations/new?state="
  )
  return new URL(url).searchParams.get("state") ?? ""
}

describe("installing on a workspace", () => {
  test("reads as not installed, with the url to start for someone who can manage", async () => {
    const mine = await read<WorkspaceGithub>(
      await ws.call("GET", "/workspaces/github")
    )
    expect(mine).toMatchObject({
      appConfigured: true,
      installed: false,
      installation: null,
      mergeMethod: "squash",
      canManage: true,
    })
    expect(mine.installUrl).toContain("/installations/new?state=")
    const theirs = await read<WorkspaceGithub>(
      await plain.call("GET", "/workspaces/github")
    )
    expect(theirs.canManage).toBe(false)
    expect(theirs.installUrl).toBeNull()
    expect(
      (await plain.call("POST", "/workspaces/github/install", {})).status
    ).toBe(403)
  })

  test("refuses an installation the person's GitHub account cannot see", async () => {
    const state = await installUrlState(ws)
    const res = await navigate(
      ws.cookie,
      `/github/install/callback?installation_id=9999&setup_action=install&state=${encodeURIComponent(state)}`
    )
    expect(reasonOf(res)).toBe("installation_not_visible")
    expect(await getDb().select().from(githubInstallations)).not.toContainEqual(
      expect.objectContaining({ organizationId: ws.workspaceId })
    )
  })

  test("refuses it when the person has not connected GitHub", async () => {
    const state = await installUrlState(ws)
    await getDb()
      .delete(githubConnections)
      .where(eq(githubConnections.userId, ws.userId))
    const res = await navigate(
      ws.cookie,
      `/github/install/callback?installation_id=${INSTALLATION_ID}&setup_action=install&state=${encodeURIComponent(state)}`
    )
    expect(reasonOf(res)).toBe("not_connected")
    expect((await connect(ws)).status).toBe(302)
  })

  test("a state of another workspace flow or person links nothing", async () => {
    const oauth = await ws.call("POST", "/account/github/connect", {})
    const oauthState =
      new URL((await read<{ url: string }>(oauth)).url).searchParams.get(
        "state"
      ) ?? ""
    const wrongFlow = await navigate(
      ws.cookie,
      `/github/install/callback?installation_id=${INSTALLATION_ID}&state=${encodeURIComponent(oauthState)}`
    )
    expect(reasonOf(wrongFlow)).toBe("state_invalid")
    const state = await installUrlState(ws)
    const wrongPerson = await navigate(
      merger.cookie,
      `/github/install/callback?installation_id=${INSTALLATION_ID}&state=${encodeURIComponent(state)}`
    )
    expect(reasonOf(wrongPerson)).toBe("state_invalid")
  })

  test("links an installation the person can see", async () => {
    const state = await installUrlState(ws)
    const res = await navigate(
      ws.cookie,
      `/github/install/callback?installation_id=${INSTALLATION_ID}&setup_action=install&state=${encodeURIComponent(state)}`
    )
    expect(
      new URL(res.headers.get("location") ?? "").searchParams.get("github")
    ).toBe("installed")
    const after = await read<WorkspaceGithub>(
      await ws.call("GET", "/workspaces/github")
    )
    expect(after).toMatchObject({
      installed: true,
      installUrl: null,
      installation: {
        accountLogin: "acme",
        accountType: "Organization",
        repositorySelection: "selected",
        manageUrl: `https://github.com/organizations/acme/settings/installations/${INSTALLATION_ID}`,
      },
    })
  })

  test("an installation already linked to another workspace is refused", async () => {
    const rival = await createTestWorkspace("ghdup")
    try {
      expect((await connect(rival)).status).toBe(302)
      const state = await installUrlState(rival)
      const res = await navigate(
        rival.cookie,
        `/github/install/callback?installation_id=${INSTALLATION_ID}&setup_action=install&state=${encodeURIComponent(state)}`
      )
      expect(reasonOf(res)).toBe("installation_already_linked")
      const rows = await getDb()
        .select()
        .from(githubInstallations)
        .where(eq(githubInstallations.installationId, INSTALLATION_ID))
      expect(rows.map((row) => row.organizationId)).toEqual([ws.workspaceId])
    } finally {
      await rival.cleanup()
    }
  })

  test("the merge method is a setting of those who manage the workspace", async () => {
    const denied = await plain.call("PATCH", "/workspaces/github", {
      mergeMethod: "rebase",
    })
    expect(denied.status).toBe(403)
    const bad = await ws.call("PATCH", "/workspaces/github", {
      mergeMethod: "ff",
    })
    expect(bad.status).toBe(400)
    const ok = await ws.call("PATCH", "/workspaces/github", {
      mergeMethod: "rebase",
    })
    expect((await read<WorkspaceGithub>(ok)).mergeMethod).toBe("rebase")
    await ws.call("PATCH", "/workspaces/github", { mergeMethod: "squash" })
  })
})

// ---------------------------------------------------------------------------
// A task's pull request and its merge
// ---------------------------------------------------------------------------

type MadeTask = { id: string; code: string; pr: number }

/** A task in `status` whose PR is `fake`, entered through the real routes. */
async function makeTask(
  fake: FakePr,
  status: "review" | "approved" | "todo" = "review",
  projectId = project.id
): Promise<MadeTask> {
  const pr = nextPr++
  github.prs.set(pr, fake)
  const created = await maker.call("POST", "/workspaces/tasks", {
    projectId,
    title: `Task for PR ${pr}`,
  })
  const { task, code } = await read<{ task: { id: string }; code: string }>(
    created
  )
  const patch = await maker.call("PATCH", `/workspaces/tasks/${task.id}`, {
    prUrl: `https://github.com/acme/app/pull/${pr}`,
    status: status === "todo" ? undefined : status,
  })
  expect(patch.status).toBe(200)
  return { id: task.id, code, pr }
}

const GREEN: [string, string, string | null][] = [
  ["build", "completed", "success"],
]

async function statusOf(
  person: { call: TestWorkspace["call"] },
  task: MadeTask,
  fresh = true
) {
  const res = await person.call(
    "GET",
    `/workspaces/tasks/${task.id}/pull-request${fresh ? "?fresh=1" : ""}`
  )
  expect(res.status).toBe(200)
  return read<PrStatusResponse>(res)
}

async function dbTask(id: string) {
  const [row] = await getDb().select().from(tasks).where(eq(tasks.id, id))
  return row
}

describe("the reviewed head", () => {
  test("is recorded when the task enters review and the app can read the PR", async () => {
    const task = await makeTask({ head: "sha-review-1", runs: GREEN })
    expect((await dbTask(task.id))?.reviewHeadSha).toBe("sha-review-1")
  })

  test("is recorded on the agent path too: link_pr, then submit without a prUrl", async () => {
    const pr = nextPr++
    github.prs.set(pr, { head: "sha-agent-1", runs: GREEN })
    const created = await ws.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "Agent flow",
    })
    const { task } = await read<{ task: { id: string } }>(created)
    const actor = {
      type: "agent" as const,
      keyId: "key-gh",
      userId: ws.userId,
      name: "Claude",
      avatar: { palette: "oceano" as const, icon: "robot" as const },
      client: null,
    }
    const scope = { organizationId: ws.workspaceId, taskId: task.id }
    await claimTask({ ...scope, actor })
    await linkPr({
      ...scope,
      actor,
      url: `https://github.com/acme/app/pull/${pr}`,
    })
    await submitForReview({ ...scope, actor, summary: "Pronto" })
    expect((await dbTask(task.id))?.reviewHeadSha).toBe("sha-agent-1")

    const fake = github.prs.get(pr)
    if (fake) fake.head = "sha-agent-2"
    const res = await statusOf(ws, { id: task.id, code: "", pr })
    expect(res.status?.blockers).toContainEqual({
      code: "head_moved",
      reviewedSha: "sha-agent-1",
      headSha: "sha-agent-2",
    })
    const blocked = await refusal(
      await mergeCall(
        ws,
        { id: task.id, code: "", pr },
        { expectedHeadSha: "sha-agent-2", approve: true }
      )
    )
    expect(blocked).toMatchObject({ status: 409, code: "BLOCKED" })
  })

  test("stays empty when the app cannot read it", async () => {
    // PR 9000 is not known to the fake: the repository is unreachable for the app.
    const created = await ws.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "Unreadable",
    })
    const { task } = await read<{ task: { id: string } }>(created)
    await ws.call("PATCH", `/workspaces/tasks/${task.id}`, {
      prUrl: "https://github.com/acme/app/pull/9000",
      status: "review",
    })
    expect((await dbTask(task.id))?.reviewHeadSha).toBeNull()
  })
})

describe("pull request status", () => {
  test("reads the status with checks, methods and the viewer's blockers", async () => {
    const task = await makeTask({
      head: "sha-status-1",
      runs: [
        ["build", "completed", "success"],
        ["e2e", "in_progress", null],
        ["lint", "completed", "failure"],
      ],
      flags: { merge: false, squash: true, rebase: true },
    })
    const res = await statusOf(ws, task)
    if (res.status === null) throw new Error(`no status: ${res.reason}`)
    expect(res.status).toMatchObject({
      url: `https://github.com/acme/app/pull/${task.pr}`,
      owner: "acme",
      repo: "app",
      number: task.pr,
      title: `PR ${task.pr}`,
      state: "open",
      headRef: "feat/thing",
      baseRef: "main",
      headSha: "sha-status-1",
      additions: 12,
      deletions: 3,
      checksState: "failure",
      mergeable: true,
      allowedMethods: ["squash", "rebase"],
      defaultMethod: "squash",
      reviewedSha: "sha-status-1",
    })
    expect(res.status.checks).toEqual([
      {
        name: "build",
        state: "success",
        durationMs: 10_000,
        url: "https://github.com/acme/app/runs/build",
      },
      {
        name: "e2e",
        state: "pending",
        durationMs: null,
        url: "https://github.com/acme/app/runs/e2e",
      },
      {
        name: "lint",
        state: "failure",
        durationMs: 10_000,
        url: "https://github.com/acme/app/runs/lint",
      },
    ])
    expect(res.status.blockers).toEqual([
      { code: "checks_failing", failing: ["lint"] },
      { code: "checks_pending", pending: 1, total: 3 },
    ])
  })

  test("says why there is nothing to show", async () => {
    const none = await ws.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "No PR",
    })
    const { task } = await read<{ task: { id: string } }>(none)
    expect(await statusOf(ws, { id: task.id, code: "", pr: 0 })).toEqual({
      status: null,
      reason: "no_pr",
    })

    const outside = await makeTask({ head: "x" })
    await ws.call("PATCH", `/workspaces/tasks/${outside.id}`, {
      prUrl: "https://github.com/acme/other/pull/1",
    })
    expect(await statusOf(ws, outside)).toEqual({
      status: null,
      reason: "not_installed",
    })
  })

  test("someone who cannot merge, or never connected, sees it in the blockers", async () => {
    const task = await makeTask({ head: "sha-viewer-1", runs: GREEN })
    const plainView = await statusOf(plain, task)
    expect(plainView.status?.blockers).toEqual([
      { code: "no_permission" },
      { code: "not_connected" },
    ])
    const mergerView = await statusOf(merger, task)
    expect(mergerView.status?.blockers).toEqual([{ code: "not_connected" }])
    expect((await statusOf(ws, task)).status?.blockers).toEqual([])
  })

  test("a moved head is a blocker; a draft too", async () => {
    const task = await makeTask({ head: "sha-old", runs: GREEN })
    const fake = github.prs.get(task.pr)
    if (fake) {
      fake.head = "sha-new"
      fake.draft = true
    }
    const res = await statusOf(ws, task)
    expect(res.status?.blockers).toEqual([
      { code: "draft" },
      { code: "head_moved", reviewedSha: "sha-old", headSha: "sha-new" },
    ])
  })

  test("a throttled read is GitHub unavailable, not a missing installation", async () => {
    const task = await makeTask({ head: "sha-throttle", runs: GREEN })
    const fake = github.prs.get(task.pr)
    if (fake) fake.throttled = true
    expect(await statusOf(ws, task)).toEqual({
      status: null,
      reason: "github_unavailable",
    })
  })

  test("is cached for a short while, unless a fresh read is asked", async () => {
    const task = await makeTask({ head: "sha-cache", runs: GREEN })
    await statusOf(ws, task)
    const count = () =>
      github.calls.filter(
        (call) => call.path === `/repos/acme/app/pulls/${task.pr}`
      ).length
    const before = count()
    await statusOf(ws, task, false)
    expect(count()).toBe(before)
    await statusOf(ws, task, true)
    expect(count()).toBe(before + 1)
  })

  test("a member who does not see the project gets 404, and so does a stranger", async () => {
    const task = await makeTask({ head: "sha-scope", runs: GREEN })
    const hidden = await scoped.call(
      "GET",
      `/workspaces/tasks/${task.id}/pull-request`
    )
    expect(hidden.status).toBe(404)
    const mergeAttempt = await scoped.call(
      "POST",
      `/workspaces/tasks/${task.id}/merge`,
      {
        expectedHeadSha: "sha-scope",
        approve: true,
      }
    )
    expect(mergeAttempt.status).toBe(404)
    const rival = await createTestWorkspace("ghrival")
    try {
      expect(
        (await rival.call("GET", `/workspaces/tasks/${task.id}/pull-request`))
          .status
      ).toBe(404)
    } finally {
      await rival.cleanup()
    }
  })
})

type MergeResult = { task: TaskDetail; merge: { method: string; sha: string } }

function mergeCall(
  person: { call: TestWorkspace["call"] },
  task: MadeTask,
  body: Record<string, unknown>
) {
  return person.call("POST", `/workspaces/tasks/${task.id}/merge`, body)
}

async function refusal(res: Response) {
  const body = await read<{ code: string; message: string }>(res)
  return { status: res.status, ...body }
}

describe("merging", () => {
  test("approves, merges with the person's token, completes, and records it all", async () => {
    heard.length = 0
    const task = await makeTask({ head: "headsha1234567", runs: GREEN })
    const before = github.calls.length
    const res = await mergeCall(ws, task, {
      expectedHeadSha: "headsha1234567",
      method: "rebase",
      approve: true,
    })
    expect(res.status).toBe(200)
    const body = await read<MergeResult>(res)
    expect(body.task.status).toBe("done")
    expect(body.merge).toMatchObject({
      method: "rebase",
      sha: "mergecommit1234567",
    })

    // GitHub saw the person's own token, the reviewed sha and the chosen method.
    const put = github.calls
      .slice(before)
      .find((call) => call.method === "PUT" && call.path.endsWith("/merge"))
    expect(put?.auth).toStartWith("Bearer ghu_token_")
    expect(put?.body).toEqual({ sha: "headsha1234567", merge_method: "rebase" })

    // History: approved, then done with the merge line.
    const events = await read<{
      items: {
        kind: string
        body: string | null
        data: { from?: string; to?: string } | null
      }[]
    }>(await ws.call("GET", `/workspaces/tasks/${task.id}/events`))
    const statuses = events.items.filter(
      (event) =>
        event.kind === "status" &&
        (event.data?.to === "approved" || event.data?.to === "done")
    )
    expect(statuses.map((event) => event.data?.to)).toEqual([
      "done",
      "approved",
    ])
    expect(statuses[0]?.body).toBe(
      `fez merge do PR #${task.pr} (rebase, mergeco)`
    )

    // Audit: the merge is high risk and names the PR, method and commit.
    const audit = await read<{ entries: WireAuditEntry[] }>(
      await ws.call("GET", "/workspaces/audit?domain=task")
    )
    const entry = audit.entries.find(
      (item) => item.action === "task.merge" && item.target?.id === task.id
    )
    expect(entry?.risk).toBe("high")
    expect(entry?.details.merge).toEqual({
      repo: "acme/app",
      number: task.pr,
      method: "rebase",
      sha: "mergecommit1234567",
      headSha: "headsha1234567",
    })
    expect(
      audit.entries.some(
        (item) => item.action === "task.approve" && item.target?.id === task.id
      )
    ).toBe(true)

    // Realtime: the workspace's streams were told.
    await Bun.sleep(150)
    expect(
      heard.some(
        (note) =>
          note.kind === "change" &&
          note.workspaceId === ws.workspaceId &&
          note.topics.includes("tasks") &&
          (note.targets ?? []).includes(task.id)
      )
    ).toBe(true)
  })

  test("an approved task merges without approving again, with the workspace's method", async () => {
    const task = await makeTask(
      { head: "approved-head-1", runs: GREEN },
      "approved"
    )
    const before = github.calls.length
    const res = await mergeCall(ws, task, {
      expectedHeadSha: "approved-head-1",
      approve: false,
    })
    expect(res.status).toBe(200)
    expect((await read<MergeResult>(res)).task.status).toBe("done")
    const put = github.calls
      .slice(before)
      .find((call) => call.method === "PUT" && call.path.endsWith("/merge"))
    expect(put?.body).toMatchObject({ merge_method: "squash" })
  })

  test("a member who may merge but is not connected is told to connect", async () => {
    const task = await makeTask({ head: "sha-nc-0000", runs: GREEN })
    const res = await refusal(
      await mergeCall(merger, task, {
        expectedHeadSha: "sha-nc-0000",
        approve: true,
      })
    )
    expect(res).toMatchObject({ status: 409, code: "NOT_CONNECTED" })
    expect((await dbTask(task.id))?.status).toBe("review")
  })

  test("without task.merge it is forbidden, and nothing changes", async () => {
    const task = await makeTask({ head: "sha-np-0000", runs: GREEN })
    const res = await mergeCall(plain, task, {
      expectedHeadSha: "sha-np-0000",
      approve: true,
    })
    expect(res.status).toBe(403)
    expect((await dbTask(task.id))?.status).toBe("review")
  })

  test("a task still in review needs approve; one in another status cannot be merged", async () => {
    const review = await makeTask({ head: "sha-st-0000", runs: GREEN })
    expect(
      await refusal(
        await mergeCall(ws, review, {
          expectedHeadSha: "sha-st-0000",
          approve: false,
        })
      )
    ).toMatchObject({ status: 409, code: "INVALID_STATUS" })
    const todo = await makeTask({ head: "sha-todo", runs: GREEN }, "todo")
    expect(
      await refusal(
        await mergeCall(ws, todo, {
          expectedHeadSha: "sha-todo",
          approve: true,
        })
      )
    ).toMatchObject({ code: "INVALID_STATUS" })
  })

  test("refuses a PR that moved after it was seen", async () => {
    const task = await makeTask({ head: "sha-seen", runs: GREEN })
    const fake = github.prs.get(task.pr)
    if (fake) fake.head = "sha-moved"
    const res = await refusal(
      await mergeCall(ws, task, { expectedHeadSha: "sha-seen", approve: true })
    )
    expect(res).toMatchObject({ status: 409, code: "HEAD_MOVED" })
    expect(
      github.calls.some((call) => call.path.endsWith(`/${task.pr}/merge`))
    ).toBe(false)
    expect((await dbTask(task.id))?.status).toBe("review")
  })

  test("refuses while checks fail or run, a draft, and a conflict", async () => {
    const failing = await makeTask({
      head: "sha-f-0000",
      runs: [["lint", "completed", "failure"]],
    })
    const res = await mergeCall(ws, failing, {
      expectedHeadSha: "sha-f-0000",
      approve: true,
    })
    expect(await refusal(res)).toMatchObject({ status: 409, code: "BLOCKED" })

    const blocked = await read<{ blockers: unknown }>(
      await mergeCall(ws, failing, {
        expectedHeadSha: "sha-f-0000",
        approve: true,
      })
    )
    expect(blocked.blockers).toEqual([
      { code: "checks_failing", failing: ["lint"] },
    ])

    const conflict = await makeTask({
      head: "sha-c-0000",
      runs: GREEN,
      mergeable: false,
    })
    const conflictBody = await read<{ code: string; blockers: unknown }>(
      await mergeCall(ws, conflict, {
        expectedHeadSha: "sha-c-0000",
        approve: true,
      })
    )
    expect(conflictBody.code).toBe("BLOCKED")
    expect(conflictBody.blockers).toEqual([{ code: "conflict", base: "main" }])

    const draft = await makeTask({
      head: "sha-d-0000",
      runs: GREEN,
      draft: true,
    })
    expect(
      (
        await read<{ blockers: unknown }>(
          await mergeCall(ws, draft, {
            expectedHeadSha: "sha-d-0000",
            approve: true,
          })
        )
      ).blockers
    ).toEqual([{ code: "draft" }])
    for (const task of [failing, conflict, draft]) {
      expect((await dbTask(task.id))?.status).toBe("review")
    }
  })

  test("refuses a PR closed without merging, and a method the repository does not allow", async () => {
    const closed = await makeTask({ head: "sha-m-0000", state: "closed" })
    expect(
      await refusal(
        await mergeCall(ws, closed, {
          expectedHeadSha: "sha-m-0000",
          approve: true,
        })
      )
    ).toMatchObject({ code: "NOT_MERGEABLE" })

    const narrow = await makeTask({
      head: "sha-n-0000",
      runs: GREEN,
      flags: { merge: false, squash: true, rebase: false },
    })
    expect(
      await refusal(
        await mergeCall(ws, narrow, {
          expectedHeadSha: "sha-n-0000",
          method: "merge",
          approve: true,
        })
      )
    ).toMatchObject({ code: "METHOD_NOT_ALLOWED" })
  })

  test("GitHub's own refusals come back with a stable code and its message", async () => {
    const cases: [number, string, string][] = [
      [405, "NOT_MERGEABLE", "Pull Request is not mergeable"],
      [
        409,
        "HEAD_MOVED",
        "Head branch was modified. Review and try the merge again.",
      ],
      [403, "GITHUB_REFUSED", "Required status check is expected"],
      [422, "GITHUB_REFUSED", "Merge method not allowed"],
    ]
    for (const [status, code, message] of cases) {
      const task = await makeTask({
        head: `sha-r${status}`,
        runs: GREEN,
        merge: { status, body: { message } },
      })
      const res = await refusal(
        await mergeCall(ws, task, {
          expectedHeadSha: `sha-r${status}`,
          approve: true,
        })
      )
      expect(res).toMatchObject({ status: 409, code, message })
      expect((await dbTask(task.id))?.status).toBe("review")
    }
  })

  test("a PR already merged on GitHub completes the task without calling merge", async () => {
    heard.length = 0
    const task = await makeTask({
      head: "sha-done-0000",
      merged: true,
      state: "closed",
      mergeCommit: "landedcommit123",
    })
    const before = github.calls.length
    const res = await mergeCall(ws, task, {
      expectedHeadSha: "sha-done-0000",
      approve: true,
    })
    expect(res.status).toBe(200)
    const body = await read<MergeResult>(res)
    expect(body.task.status).toBe("done")
    expect(body.merge).toMatchObject({ method: null, sha: "landedcommit123" })
    expect(
      github.calls
        .slice(before)
        .some((call) => call.method === "PUT" && call.path.endsWith("/merge"))
    ).toBe(false)
    const events = await read<{
      items: { kind: string; body: string | null }[]
    }>(await ws.call("GET", `/workspaces/tasks/${task.id}/events`))
    expect(events.items.map((event) => event.body)).toContain(
      `PR #${task.pr} já estava mergeado no GitHub (landedc)`
    )
    const audit = await read<{ entries: WireAuditEntry[] }>(
      await ws.call("GET", "/workspaces/audit?domain=task")
    )
    expect(
      audit.entries.find(
        (item) => item.action === "task.merge" && item.target?.id === task.id
      )?.details.merge
    ).toMatchObject({ method: null, sha: "landedcommit123" })
    await Bun.sleep(150)
    expect(
      heard.some(
        (note) =>
          note.kind === "change" && (note.targets ?? []).includes(task.id)
      )
    ).toBe(true)
  })

  test("a merge call cut off is checked again: merged completes the task, otherwise 502", async () => {
    const landed = await makeTask({
      head: "sha-drop-1",
      runs: GREEN,
      dropMerge: { landsOnDrop: true },
    })
    const res = await mergeCall(ws, landed, {
      expectedHeadSha: "sha-drop-1",
      approve: true,
    })
    expect(res.status).toBe(200)
    const body = await read<MergeResult>(res)
    expect(body.task.status).toBe("done")
    expect(body.merge).toMatchObject({
      method: "squash",
      sha: "droppedmerge99",
    })

    const lost = await makeTask({
      head: "sha-drop-2",
      runs: GREEN,
      dropMerge: { landsOnDrop: false },
    })
    expect(
      await refusal(
        await mergeCall(ws, lost, {
          expectedHeadSha: "sha-drop-2",
          approve: true,
        })
      )
    ).toMatchObject({ status: 502, code: "GITHUB_UNAVAILABLE" })
    expect((await dbTask(lost.id))?.status).toBe("review")
  })

  test("an unreachable GitHub is a 502 and the task stays", async () => {
    const task = await makeTask({
      head: "sha-down",
      runs: GREEN,
      merge: { status: 503, body: { message: "Service Unavailable" } },
    })
    expect(
      await refusal(
        await mergeCall(ws, task, {
          expectedHeadSha: "sha-down",
          approve: true,
        })
      )
    ).toMatchObject({ status: 502, code: "GITHUB_UNAVAILABLE" })
    expect((await dbTask(task.id))?.status).toBe("review")
  })

  test("an expired connection that GitHub no longer renews asks to connect again", async () => {
    const task = await makeTask({ head: "sha-exp", runs: GREEN })
    await getDb()
      .update(githubConnections)
      .set({ accessExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(githubConnections.userId, ws.userId))
    github.refreshWorks = false
    try {
      expect(
        await refusal(
          await mergeCall(ws, task, {
            expectedHeadSha: "sha-exp",
            approve: true,
          })
        )
      ).toMatchObject({ status: 409, code: "TOKEN_EXPIRED" })
    } finally {
      github.refreshWorks = true
    }
    expect((await dbTask(task.id))?.status).toBe("review")
    // Connecting again fixes it.
    expect((await connect(ws)).status).toBe(302)
    expect(
      (await mergeCall(ws, task, { expectedHeadSha: "sha-exp", approve: true }))
        .status
    ).toBe(200)
  })

  test("a task with no pull request cannot be merged", async () => {
    const created = await ws.call("POST", "/workspaces/tasks", {
      projectId: project.id,
      title: "No PR",
    })
    const { task } = await read<{ task: { id: string } }>(created)
    await ws.call("PATCH", `/workspaces/tasks/${task.id}`, {
      status: "approved",
    })
    expect(
      await refusal(
        await mergeCall(
          ws,
          { id: task.id, code: "", pr: 0 },
          {
            expectedHeadSha: "abcdef1",
            approve: false,
          }
        )
      )
    ).toMatchObject({ code: "NO_PR" })
  })

  test("the complete-without-merge action still works on an approved task", async () => {
    const task = await makeTask({ head: "sha-skip", runs: GREEN }, "approved")
    const res = await ws.call("POST", `/workspaces/tasks/${task.id}/complete`)
    expect(res.status).toBe(200)
    expect((await read<{ task: TaskDetail }>(res)).task.status).toBe("done")
  })
})

describe("reviewing the new changes (já revisei)", () => {
  function reviewHead(
    person: { call: TestWorkspace["call"] },
    task: MadeTask,
    headSha: string
  ) {
    return person.call("POST", `/workspaces/tasks/${task.id}/review-head`, {
      headSha,
    })
  }

  test("accepts the current head, lifts the blocker and records who did it", async () => {
    heard.length = 0
    const task = await makeTask({ head: "sha-rev-old1", runs: GREEN })
    const fake = github.prs.get(task.pr)
    if (fake) fake.head = "sha-rev-new1"
    expect((await statusOf(ws, task)).status?.blockers).toContainEqual({
      code: "head_moved",
      reviewedSha: "sha-rev-old1",
      headSha: "sha-rev-new1",
    })

    const res = await reviewHead(ws, task, "sha-rev-new1")
    expect(res.status).toBe(200)
    expect((await dbTask(task.id))?.reviewHeadSha).toBe("sha-rev-new1")
    expect((await statusOf(ws, task)).status?.blockers).toEqual([])

    const events = await read<{ items: { body: string | null }[] }>(
      await ws.call("GET", `/workspaces/tasks/${task.id}/events`)
    )
    expect(events.items.map((event) => event.body)).toContain(
      `revisou as mudanças novas do PR #${task.pr}`
    )
    const audit = await read<{ entries: WireAuditEntry[] }>(
      await ws.call("GET", "/workspaces/audit?domain=task")
    )
    expect(
      audit.entries.some(
        (item) =>
          item.action === "task.review_head" && item.target?.id === task.id
      )
    ).toBe(true)
    await Bun.sleep(150)
    expect(
      heard.some(
        (note) =>
          note.kind === "change" && (note.targets ?? []).includes(task.id)
      )
    ).toBe(true)
  })

  test("refuses a head that is not the current one, and a PR no longer open", async () => {
    const task = await makeTask({ head: "sha-rev-old2", runs: GREEN })
    const fake = github.prs.get(task.pr)
    if (fake) fake.head = "sha-rev-new2"
    expect(
      await refusal(await reviewHead(ws, task, "sha-rev-old2"))
    ).toMatchObject({
      status: 409,
      code: "HEAD_MOVED",
      headSha: "sha-rev-new2",
    })
    expect((await dbTask(task.id))?.reviewHeadSha).toBe("sha-rev-old2")
    if (fake) fake.state = "closed"
    expect(
      await refusal(await reviewHead(ws, task, "sha-rev-new2"))
    ).toMatchObject({ status: 409, code: "NOT_MERGEABLE" })
  })

  test("needs task.merge and the project, and a task in review or approved", async () => {
    const task = await makeTask({ head: "sha-rev-old3", runs: GREEN })
    expect((await reviewHead(plain, task, "sha-rev-old3")).status).toBe(403)
    expect((await reviewHead(scoped, task, "sha-rev-old3")).status).toBe(404)
    const todo = await makeTask({ head: "sha-rev-todo", runs: GREEN }, "todo")
    expect(
      await refusal(await reviewHead(ws, todo, "sha-rev-todo"))
    ).toMatchObject({ status: 409, code: "INVALID_STATUS" })
    const approved = await makeTask(
      { head: "sha-rev-appr", runs: GREEN },
      "approved"
    )
    expect((await reviewHead(ws, approved, "sha-rev-appr")).status).toBe(200)
  })
})

describe("renewing a person's token when GitHub is in trouble", () => {
  test("an outage or a dropped connection is a 502, not an expired connection", async () => {
    for (const mode of ["down", "drop"] as const) {
      await expireAccess()
      github.refreshMode = mode
      try {
        const error = await userToken(ws.userId).then(
          () => null,
          (thrown: unknown) => thrown
        )
        expect(error).toBeInstanceOf(GithubUnavailableError)
      } finally {
        github.refreshMode = "ok"
      }
    }
    // The connection is untouched: the next try renews it.
    expect(await userToken(ws.userId)).toStartWith("ghu_token_")
  })

  test("the route answers 502 GITHUB_UNAVAILABLE while the refresh is down", async () => {
    await expireAccess()
    github.refreshMode = "down"
    try {
      const task = await makeTask({ head: "sha-refresh-down", runs: GREEN })
      const res = await ws.call("POST", `/workspaces/tasks/${task.id}/merge`, {
        expectedHeadSha: "sha-refresh-down",
        approve: true,
      })
      expect(await refusal(res)).toMatchObject({
        status: 502,
        code: "GITHUB_UNAVAILABLE",
      })
      expect((await dbTask(task.id))?.status).toBe("review")
    } finally {
      github.refreshMode = "ok"
    }
  })

  test("keeps the previous refresh token when GitHub sends no new one", async () => {
    await expireAccess()
    const before = await storedRefresh()
    expect(before).toStartWith("ghr_refresh_")
    github.refreshMode = "no_rotation"
    try {
      expect(await userToken(ws.userId)).toStartWith("ghu_token_")
    } finally {
      github.refreshMode = "ok"
    }
    expect(await storedRefresh()).toBe(before)
  })
})

describe("unlinking and disconnecting", () => {
  test("a member without access cannot unlink; the owner can", async () => {
    expect((await plain.call("DELETE", "/workspaces/github")).status).toBe(403)
    const res = await ws.call("DELETE", "/workspaces/github")
    expect(await read<{ unlinked: boolean }>(res)).toEqual({ unlinked: true })
    const state = await read<WorkspaceGithub>(
      await ws.call("GET", "/workspaces/github")
    )
    expect(state.installed).toBe(false)
    expect(
      await statusOf(ws, {
        id: (await makeTask({ head: "z" })).id,
        code: "",
        pr: 0,
      })
    ).toEqual({ status: null, reason: "not_installed" })
  })

  test("disconnecting removes the connection and revokes the grant", async () => {
    const before = github.calls.length
    const res = await ws.call("DELETE", "/account/github")
    expect(await read<{ disconnected: boolean }>(res)).toEqual({
      disconnected: true,
    })
    expect(
      (await read<GithubAccountState>(await ws.call("GET", "/account/github")))
        .connection
    ).toBeNull()
    expect(
      github.calls
        .slice(before)
        .some(
          (call) => call.method === "DELETE" && call.path.includes("/grant")
        )
    ).toBe(true)
  })
})
