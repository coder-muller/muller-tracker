/**
 * Realtime integration suite: real API processes, real Postgres, real SSE.
 *
 * Run (needs the local database from the root .env):
 *
 *   bun run --cwd apps/api test:realtime
 *
 * It spawns two API processes (A and B), creates fixtures under a unique
 * `rt…` prefix through direct inserts, drives mutations through the real
 * HTTP API, and deletes everything it created afterwards. The ~40 s idle
 * scenario makes the whole run take about a minute.
 */
/* oxlint-disable eslint/no-await-in-loop -- steps of a scenario run in order */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { z } from "zod"

import { publishRevoke, publishRevokeUser } from "./publish"
import {
  call,
  cleanupFixtures,
  createFixtures,
  listenBackendsOf,
  startApi,
  stringAt,
  terminateBackends,
  type Actor,
  type ApiProcess,
  type Fixtures,
} from "./integration-support"
import { connectSse, type SseConnection, type SseFrame } from "./sse-client"

const FANOUT_MS = 2_000

let a: ApiProcess
let b: ApiProcess
let fx: Fixtures
let leftovers = -1
const connections: SseConnection[] = []

beforeAll(async () => {
  try {
    ;[a, b] = await Promise.all([startApi(), startApi()])
    fx = await createFixtures()
  } catch (error) {
    await stopAll()
    throw error
  }
}, 60_000)

async function stopAll() {
  for (const connection of connections) connection.close()
  await Promise.all([a?.stop(), b?.stop()])
}

afterAll(async () => {
  await stopAll()
  if (fx) leftovers = await cleanupFixtures(fx.prefix)
  expect(leftovers).toBe(0)
}, 30_000)

const streamUrl = (api: ApiProcess, workspaceId?: string) =>
  workspaceId
    ? `${api.base}/api/realtime?workspace=${encodeURIComponent(workspaceId)}`
    : `${api.base}/api/realtime`

/** Opens a stream on `api` for `workspaceId` (only the user room without). */
async function stream(
  api: ApiProcess,
  actor: { cookie: string },
  workspaceId?: string
) {
  const connection = await connectSse(streamUrl(api, workspaceId), actor.cookie)
  connections.push(connection)
  expect(connection.status).toBe(200)
  await connection.waitFor((frame) => frame.event === "ready", 5_000)
  return connection
}

const changeData = z.strictObject({
  room: z.enum(["workspace", "user"]),
  topics: z
    .array(
      z.enum([
        // The workspace room
        "workspace",
        "members",
        "invitations",
        "audit",
        // The user room
        "workspaces",
        "session",
        "account",
        "security",
      ])
    )
    .min(1),
  at: z.number(),
  origin: z.string().nullable(),
  // The records a change touched, when it says.
  targets: z.array(z.string()).optional(),
})

function change(frame: SseFrame) {
  expect(frame.event).toBe("change")
  return changeData.parse(frame.data)
}

/** A change frame carrying `topic` and the tab origin the caller sent. */
const changeFrom = (origin: string, topic: string) => (frame: SseFrame) =>
  frame.event === "change" &&
  changeData.safeParse(frame.data).data?.origin === origin &&
  changeOn(topic)(frame)

/** Any workspace-room frame announcing `topic`, whoever made it. */
const changeOn = (topic: string) => (frame: SseFrame) => {
  const data = frame.event === "change" && changeData.safeParse(frame.data).data
  return (
    data !== false &&
    data?.room === "workspace" &&
    data.topics.some((t) => t === topic)
  )
}

/** Any user-room frame announcing `topic`. */
const userOn = (topic: string) => (frame: SseFrame) => {
  const data = frame.event === "change" && changeData.safeParse(frame.data).data
  return (
    data !== false &&
    data?.room === "user" &&
    data.topics.some((t) => t === topic)
  )
}

/** Renames what the owner calls their position: a workspace change. */
async function renameOwnerLabel(
  api: ApiProcess,
  actor: Actor,
  label: string,
  origin?: string
) {
  const res = await call(api, actor, "PATCH", "/api/workspaces/owner-label", {
    workspace: fx.w1,
    origin,
    body: { label },
  })
  expect(res.status).toBe(200)
}

/** A workspace change: the control that proves a stream is alive. */
async function control(api: ApiProcess, watcher: SseConnection) {
  const mark = watcher.frames.length
  await renameOwnerLabel(api, fx.owner, `Dono ${fx.origin().slice(-6)}`)
  await watcher.waitFor(changeOn("workspace"), FANOUT_MS, mark)
}

const authOrigin = () => ({
  origin: new URL(process.env.BETTER_AUTH_URL ?? "").origin,
})

const NO_PERMISSIONS = { permissions: {} }

// 1 ----------------------------------------------------------------------
test("auth: 401 without cookie, 409 on a workspace mismatch, 200 event-stream with ready (the user room alone without a workspace)", async () => {
  const anonymous = await connectSse(streamUrl(a, fx.w1))
  expect(anonymous.status).toBe(401)

  const mismatch = await connectSse(streamUrl(a, fx.w2), fx.owner.cookie)
  expect(mismatch.status).toBe(409)

  // Without a workspace it is the person's own user room alone.
  const bare = await connectSse(streamUrl(a), fx.owner.cookie)
  connections.push(bare)
  expect(bare.status).toBe(200)
  await bare.waitFor((frame) => frame.event === "ready", 5_000)
  bare.close()

  const ok = await connectSse(streamUrl(a, fx.w1), fx.owner.cookie)
  connections.push(ok)
  expect(ok.status).toBe(200)
  expect(ok.headers.get("content-type")).toContain("text/event-stream")
  expect(ok.headers.get("cache-control")).toContain("no-store")
  const ready = await ok.waitFor((frame) => frame.event === "ready", 5_000)
  expect(ready.event).toBe("ready")
  expect(ok.frames[0]?.event).toBe("ready")
  ok.close()
}, 20_000)

// 2 ----------------------------------------------------------------------
test("fan-out: a workspace change made through A is announced on B, with the origin only to the actor", async () => {
  const actorTab = await stream(b, fx.owner, fx.w1)
  const memberStream = await stream(b, fx.member, fx.w1)

  const origin = fx.origin()
  await renameOwnerLabel(a, fx.owner, "Diretoria", origin)

  // The actor's other tab learns the origin, so the tab that wrote can skip.
  const own = await actorTab.waitFor(changeFrom(origin, "workspace"), FANOUT_MS)
  expect(change(own).origin).toBe(origin)
  // Another person hears the change, never someone else's tab origin.
  const seen = await memberStream.waitFor(changeOn("workspace"), FANOUT_MS)
  expect(change(seen).origin).toBeNull()
  expect(memberStream.frames.some((frame) => frame.raw.includes(origin))).toBe(
    false
  )

  actorTab.close()
  memberStream.close()
}, 20_000)

// 3 ----------------------------------------------------------------------
test("better-auth routes announce themselves: renaming the workspace reaches other members and their switchers", async () => {
  const watcher = await stream(b, fx.member, fx.w1)
  // The member's other tab looks at another place: only its user room.
  const switcher = await stream(a, fx.member)
  const mark = watcher.frames.length

  const rename = await call(
    a,
    fx.owner,
    "POST",
    "/api/auth/organization/update",
    {
      body: {
        organizationId: fx.w1,
        data: { name: `Renamed ${fx.prefix}` },
      },
      headers: authOrigin(),
    }
  )
  expect(rename.status).toBe(200)
  const frame = await watcher.waitFor(changeOn("workspace"), FANOUT_MS, mark)
  expect(change(frame).origin).toBeNull()
  await switcher.waitFor(userOn("workspaces"), FANOUT_MS)
  watcher.close()
  switcher.close()
}, 20_000)

// 4 ----------------------------------------------------------------------
test("isolation: a stream of workspace W2 hears nothing of W1, but is alive for W2", async () => {
  const outsider = await stream(b, fx.other, fx.w2)

  const w1Origin = fx.origin()
  await renameOwnerLabel(a, fx.owner, "Outro nome", w1Origin)

  // Nothing from W1 within the window...
  const quiet = await outsider.stays((frame) => frame.event !== "ready", 1_500)
  expect(quiet).toBe(true)

  // ...and a control change in W2 proves the stream is not just dead.
  const w2Origin = fx.origin()
  const res = await call(a, fx.other, "PATCH", "/api/workspaces/owner-label", {
    workspace: fx.w2,
    origin: w2Origin,
    body: { label: "Dona" },
  })
  expect(res.status).toBe(200)
  await outsider.waitFor(changeFrom(w2Origin, "workspace"), FANOUT_MS)
  expect(outsider.frames.some((frame) => frame.raw.includes(w1Origin))).toBe(
    false
  )
  outsider.close()
}, 20_000)

// 5 ----------------------------------------------------------------------
test("invitations: inviting, resending and cancelling announce `invitations`, and accepting adds `members`", async () => {
  const joiner = await fx.addMember(fx.w2)
  const watcher = await stream(b, fx.member, fx.w1)
  const inviterTab = await stream(b, fx.owner, fx.w1)
  // The invitee's inbox: the user room, whichever workspace they look at.
  const inbox = await stream(b, joiner)

  const inviteOrigin = fx.origin()
  const sent = await call(a, fx.owner, "POST", "/api/workspaces/invitations", {
    workspace: fx.w1,
    origin: inviteOrigin,
    body: { emails: [joiner.email], preset: "basic" },
  })
  expect(sent.status).toBe(200)
  const invitationId = stringAt(sent.json, "results", "0", "invitationId")
  const frame = await watcher.waitFor(changeOn("invitations"), FANOUT_MS)
  expect(change(frame).origin).toBeNull()
  await inviterTab.waitFor(changeFrom(inviteOrigin, "invitations"), FANOUT_MS)
  const arrived = await inbox.waitFor(userOn("invitations"), FANOUT_MS)
  expect(change(arrived).origin).toBeNull()

  // The same invitation, cancelled and sent again.
  let mark = watcher.frames.length
  const cancelled = await call(
    a,
    fx.owner,
    "DELETE",
    `/api/workspaces/invitations/${invitationId}`,
    { workspace: fx.w1, origin: fx.origin() }
  )
  expect(cancelled.status).toBe(200)
  await watcher.waitFor(changeOn("invitations"), FANOUT_MS, mark)
  await inbox.waitFor(userOn("invitations"), FANOUT_MS, 1)

  const again = await call(a, fx.owner, "POST", "/api/workspaces/invitations", {
    workspace: fx.w1,
    origin: fx.origin(),
    body: { emails: [joiner.email], preset: "basic" },
  })
  expect(again.status).toBe(200)
  const secondId = stringAt(again.json, "results", "0", "invitationId")

  // Accepting goes through better-auth's own route: members and invitations.
  mark = watcher.frames.length
  const inboxMark = inbox.frames.length
  const accepted = await call(
    a,
    joiner,
    "POST",
    "/api/auth/organization/accept-invitation",
    { body: { invitationId: secondId }, headers: authOrigin() }
  )
  expect(accepted.status).toBe(200)
  const joined = await watcher.waitFor(changeOn("members"), FANOUT_MS, mark)
  expect(change(joined).topics).toContain("invitations")
  // The person who accepted sees their lists and session change.
  await inbox.waitFor(userOn("workspaces"), FANOUT_MS, inboxMark)
  await inbox.waitFor(userOn("session"), FANOUT_MS, inboxMark)

  watcher.close()
  inviterTab.close()
  inbox.close()
}, 30_000)

// 6 ----------------------------------------------------------------------
test("access: a saved access reaches the whole workspace as `members` and only the member as `workspace`", async () => {
  const target = await fx.addMember(fx.w1)
  const bystander = await fx.addMember(fx.w1)
  const targetStream = await stream(b, target, fx.w1)
  const bystanderStream = await stream(b, bystander, fx.w1)
  const targetOther = await stream(a, target, fx.w1)
  const targetId = target.memberIds.get(fx.w1) ?? ""

  const origin = fx.origin()
  const saved = await call(
    a,
    fx.owner,
    "PUT",
    `/api/workspaces/members/${targetId}/access`,
    {
      workspace: fx.w1,
      origin,
      body: { permissions: { audit: ["read"] } },
    }
  )
  expect(saved.status).toBe(200)

  for (const watcher of [targetStream, targetOther]) {
    await watcher.waitFor(changeOn("members"), FANOUT_MS)
    await watcher.waitFor(changeOn("workspace"), FANOUT_MS)
  }
  // The member list names the one member it touched, and only that.
  const listed = await bystanderStream.waitFor(changeOn("members"), FANOUT_MS)
  expect(change(listed).targets).toEqual([targetId])
  // The change is also a new line in the log.
  expect(change(listed).topics).toContain("audit")
  expect(listed.raw).not.toContain(target.userId)
  // The workspace's data carries the target's own rights: nobody else hears it.
  expect(
    await bystanderStream.stays(
      changeOn("workspace"),
      1_000,
      bystanderStream.frames.length
    )
  ).toBe(true)

  // A save that changes nothing announces nothing.
  const mark = targetStream.frames.length
  const same = await call(
    a,
    fx.owner,
    "PUT",
    `/api/workspaces/members/${targetId}/access`,
    {
      workspace: fx.w1,
      body: { permissions: { audit: ["read"] } },
    }
  )
  expect(same.status).toBe(200)
  expect(await targetStream.stays(changeOn("workspace"), 1_000, mark)).toBe(
    true
  )
  await control(a, bystanderStream)

  // Nobody without member.update changes anyone's access.
  const denied = await call(
    a,
    bystander,
    "PUT",
    `/api/workspaces/members/${targetId}/access`,
    { workspace: fx.w1, body: NO_PERMISSIONS }
  )
  expect(denied.status).toBe(403)

  targetStream.close()
  targetOther.close()
  bystanderStream.close()
}, 30_000)

// 7 ----------------------------------------------------------------------
test("revoke: removing a member sends `revoked` and closes their stream; the others' stay open", async () => {
  const removed = await fx.addMember(fx.w1)
  const removedStream = await stream(b, removed, fx.w1)
  // The same person's other tab, with no workspace open: only the user room.
  const removedInbox = await stream(a, removed)
  const ownerStream = await stream(b, fx.owner, fx.w1)
  const memberStream = await stream(a, fx.member, fx.w1)

  const origin = fx.origin()
  const res = await call(
    a,
    fx.owner,
    "DELETE",
    `/api/workspaces/members/${removed.memberIds.get(fx.w1)}`,
    { workspace: fx.w1, origin }
  )
  expect(res.status).toBe(200)

  await removedStream.waitFor((frame) => frame.event === "revoked", FANOUT_MS)
  expect(await removedStream.waitClosed(2_000)).toBe(true)
  // Their lists lose the workspace; a stream with no workspace stays open.
  await removedInbox.waitFor(userOn("workspaces"), FANOUT_MS)
  await removedInbox.waitFor(userOn("session"), FANOUT_MS)
  expect(removedInbox.isClosed()).toBe(false)
  removedInbox.close()

  // The owner is told the member list changed (naming the member removed)
  // and keeps the stream.
  const told = await ownerStream.waitFor(
    changeFrom(origin, "members"),
    FANOUT_MS
  )
  expect(change(told).targets).toEqual([removed.memberIds.get(fx.w1) ?? ""])
  expect(ownerStream.isClosed()).toBe(false)
  expect(ownerStream.frames.some((frame) => frame.event === "revoked")).toBe(
    false
  )
  // Another member (on another process) is untouched too.
  await memberStream.waitFor(changeOn("members"), FANOUT_MS)
  expect(memberStream.isClosed()).toBe(false)

  // The removed person cannot come back with the same session.
  const retry = await connectSse(streamUrl(b, fx.w1), removed.cookie)
  expect(retry.status).not.toBe(200)

  ownerStream.close()
  memberStream.close()
}, 30_000)

// 7b ---------------------------------------------------------------------
test("leave: leaving closes only the leaver's streams and tells the rest", async () => {
  const leaver = await fx.addMember(fx.w1)
  const leaverStream = await stream(b, leaver, fx.w1)
  const leaverInbox = await stream(a, leaver)
  const ownerStream = await stream(b, fx.owner, fx.w1)

  const res = await call(a, leaver, "POST", "/api/workspaces/leave", {
    workspace: fx.w1,
  })
  expect(res.status).toBe(200)

  await leaverStream.waitFor((frame) => frame.event === "revoked", FANOUT_MS)
  expect(await leaverStream.waitClosed(2_000)).toBe(true)
  await leaverInbox.waitFor(userOn("workspaces"), FANOUT_MS)
  await leaverInbox.waitFor(userOn("session"), FANOUT_MS)
  leaverInbox.close()
  await ownerStream.waitFor(changeOn("members"), FANOUT_MS)
  expect(ownerStream.isClosed()).toBe(false)
  ownerStream.close()
}, 20_000)

// 8 ----------------------------------------------------------------------
test("resync: killing B's LISTEN backend makes its streams resync, and changes still arrive", async () => {
  const watcher = await stream(b, fx.owner, fx.w1)

  const backends = await listenBackendsOf(b.pid)
  expect(backends.length).toBeGreaterThan(0)
  await terminateBackends(backends)

  await watcher.waitFor((frame) => frame.event === "resync", 20_000)

  const origin = fx.origin()
  await renameOwnerLabel(a, fx.owner, "Depois do resync", origin)
  await watcher.waitFor(changeFrom(origin, "workspace"), 5_000)

  // The listener is back on a fresh backend.
  expect((await listenBackendsOf(b.pid)).length).toBeGreaterThan(0)
  watcher.close()
}, 40_000)

// 9 ----------------------------------------------------------------------
test("idle: a stream outlives Bun's 10 s idle timeout, pings by name and still receives changes", async () => {
  const watcher = await stream(b, fx.owner, fx.w1)

  // 12 s with no traffic: past the default idleTimeout, before the 25 s ping.
  expect(await watcher.waitClosed(12_000)).toBe(false)
  // The named heartbeat (not an SSE comment) arrives at 25 s.
  const ping = await watcher.waitFor((frame) => frame.event === "ping", 20_000)
  expect(ping.raw).toBe("{}")
  expect(watcher.comments).toEqual([])

  const origin = fx.origin()
  await renameOwnerLabel(a, fx.owner, "Depois do ping", origin)
  await watcher.waitFor(changeFrom(origin, "workspace"), FANOUT_MS)
  expect(watcher.isClosed()).toBe(false)
  watcher.close()
}, 50_000)

// 10 ---------------------------------------------------------------------
// The per-process MAX_STREAMS (1000) is a constant with no env override, so
// only the per-person cap is provoked here.
test("capacity: a person's 11th stream in one process gets 503 REALTIME_FULL", async () => {
  const heavy = await fx.addMember(fx.w1)
  const open: SseConnection[] = []
  for (let i = 0; i < 10; i += 1) open.push(await stream(b, heavy, fx.w1))

  const refused = await connectSse(streamUrl(b, fx.w1), heavy.cookie)
  expect(refused.status).toBe(503)
  expect(refused.headers.get("retry-after")).toBe("30")

  // Another process has its own count, and releasing frees a slot.
  const elsewhere = await stream(a, heavy, fx.w1)
  elsewhere.close()
  open.pop()?.close()
  await Bun.sleep(300)
  const again = await stream(b, heavy, fx.w1)
  again.close()
  for (const connection of open) connection.close()
}, 30_000)

// 11 ---------------------------------------------------------------------
// Deleting a workspace or an account needs an e-mailed code or a passkey, so
// those routes are not driven here: the test publishes what they publish after
// the commit, through the same NOTIFY the routes use.
test("delete: a revoke for the whole workspace reaches everyone in it, on both processes", async () => {
  const doomed = await fx.addMember(fx.w2)
  const ownerStream = await stream(b, fx.other, fx.w2)
  const memberStream = await stream(a, doomed, fx.w2)

  await publishRevoke({ workspaceId: fx.w2 })

  for (const watcher of [ownerStream, memberStream]) {
    await watcher.waitFor((frame) => frame.event === "revoked", FANOUT_MS)
    expect(await watcher.waitClosed(2_000)).toBe(true)
  }
}, 20_000)

test("account removed: revoke-user closes every stream of the person, whatever it looks at", async () => {
  const gone = await fx.addMember(fx.w1)
  const withWorkspace = await stream(b, gone, fx.w1)
  const inbox = await stream(a, gone)
  const bystander = await stream(b, fx.member, fx.w1)

  await publishRevokeUser({ userId: gone.userId })

  for (const watcher of [withWorkspace, inbox]) {
    await watcher.waitFor((frame) => frame.event === "revoked", FANOUT_MS)
    expect(await watcher.waitClosed(2_000)).toBe(true)
  }
  await control(a, bystander)
  expect(bystander.isClosed()).toBe(false)
  bystander.close()
}, 20_000)

// 12 ---------------------------------------------------------------------
test("every change frame seen during the run is exactly room, topics, at and origin", () => {
  let seen = 0
  for (const connection of connections) {
    for (const frame of connection.frames) {
      if (frame.event !== "change") continue
      change(frame)
      seen += 1
    }
  }
  expect(seen).toBeGreaterThan(5)
})
