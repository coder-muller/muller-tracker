import { afterAll, describe, expect, test } from "bun:test"
import { eq, inArray } from "drizzle-orm"

import { app } from "../app"
import { getDb } from "../db"
import { members, sessions, users, workspaces } from "../db/schema"

/**
 * The account and workspace paths against the real database: sign-up, the
 * session cookie, a workspace and its invitation, the audit log, and the
 * Account > Sessions list on a session older than better-auth's `freshAge`.
 */
const ORIGIN = "http://localhost:5173"
const suffix = crypto.randomUUID().slice(0, 8)
const email = `it-${suffix}@example.com`
const password = "Senha1234"

const db = getDb()
const workspaceIds: string[] = []

let cookie = ""

/** The JSON body as the shape the test expects (it asserts on it right after). */
async function read<T>(res: Response): Promise<T> {
  const body: unknown = await res.json()
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper: the assertions that follow check the shape
  return body as T
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {}
) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: {
      origin: ORIGIN,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return res
}

afterAll(async () => {
  if (workspaceIds.length > 0) {
    await db.delete(workspaces).where(inArray(workspaces.id, workspaceIds))
  }
  await db.delete(users).where(eq(users.email, email))
})

describe("account and workspace flow", () => {
  test("signs up, verifies and signs in", async () => {
    const signUp = await call("POST", "/auth/sign-up/email", {
      name: "Ana Integração",
      email,
      password,
    })
    expect(signUp.status).toBe(200)

    // The code goes to the email log; verifying it is covered by unit tests.
    await db
      .update(users)
      .set({ emailVerified: true })
      .where(eq(users.email, email))

    const signIn = await call("POST", "/auth/sign-in/email", {
      email,
      password,
    })
    expect(signIn.status).toBe(200)
    cookie = signIn.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ")
    expect(cookie).toContain("session_token")
  })

  test("lists sessions even when the session is older than a day", async () => {
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
    await db
      .update(sessions)
      .set({ createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) })
      .where(eq(sessions.userId, user.id))

    const res = await call("GET", "/auth/list-sessions")
    expect(res.status).toBe(200)
    const list = await read<unknown[]>(res)
    expect(list).toHaveLength(1)
  })

  let workspaceId = ""

  test("creates a workspace and makes it active", async () => {
    const res = await call("POST", "/auth/organization/create", {
      name: "Equipe Integração",
      slug: "x",
    })
    expect(res.status).toBe(200)
    const created = await read<{ id: string; slug: string }>(res)
    workspaceId = created.id
    workspaceIds.push(workspaceId)
    expect(created.slug).toStartWith("equipe-integracao")

    const [owner] = await db
      .select({ role: members.role })
      .from(members)
      .where(eq(members.organizationId, workspaceId))
    expect(owner?.role).toBe("owner")

    const session = await call("GET", "/auth/get-session")
    const body = await read<{
      session: { activeOrganizationId: string }
    }>(session)
    expect(body.session.activeOrganizationId).toBe(workspaceId)
  })

  test("reads the workspace and refuses another workspace's header", async () => {
    const scope = { "x-workspace-id": workspaceId }
    const current = await call("GET", "/workspaces/current", undefined, scope)
    expect(current.status).toBe(200)
    const body = await read<{
      workspace: { name: string }
      me: { isOwner: boolean }
    }>(current)
    expect(body.workspace.name).toBe("Equipe Integração")
    expect(body.me.isOwner).toBe(true)

    const stale = await call("GET", "/workspaces/current", undefined, {
      "x-workspace-id": "someone-elses",
    })
    expect(stale.status).toBe(409)
    expect((await read<{ code: string }>(stale)).code).toBe("WORKSPACE_CHANGED")
  })

  test("invites a member and records it in the audit log", async () => {
    const scope = { "x-workspace-id": workspaceId }
    const invite = await call(
      "POST",
      "/workspaces/invitations",
      { emails: [`guest-${suffix}@example.com`], preset: "basic" },
      scope
    )
    expect(invite.status).toBe(200)
    const { results } = await read<{
      results: { status: string }[]
    }>(invite)
    expect(results[0]?.status).toBe("invited")

    const list = await call("GET", "/workspaces/members", undefined, scope)
    const people = await read<{
      members: unknown[]
      invitations: unknown[]
    }>(list)
    expect(people.members).toHaveLength(1)
    expect(people.invitations).toHaveLength(1)

    const audit = await call("GET", "/workspaces/audit", undefined, scope)
    const page = await read<{ entries: { action: string }[] }>(audit)
    expect(page.entries.map((entry) => entry.action)).toEqual([
      "invitation.create",
      "workspace.create",
    ])
  })
})
