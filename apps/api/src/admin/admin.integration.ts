/* oxlint-disable eslint/no-await-in-loop -- steps of a scenario run in order */
/**
 * Platform admin integration suite: a real API process, real Postgres.
 * Needs the local database from the root .env (`bun run test:integration`).
 *
 * The routes that spend an e-mailed code or a passkey (ban, sign out
 * everywhere, remove) are covered by their unit tests and by hand; here: the
 * access rule, the account list, the activity report and its live stream.
 */
import { afterAll, beforeAll, expect, test } from "bun:test"
import { eq, like } from "drizzle-orm"
import { z } from "zod"

import { getDb } from "../db"
import { adminAuditLog, users } from "../db/schema"
import {
  call,
  cleanupFixtures,
  createFixtures,
  startApi,
  type ApiProcess,
  type Fixtures,
} from "../realtime/integration-support"
import { publishActivity } from "../realtime/publish"
import { connectSse, type SseConnection } from "../realtime/sse-client"
import { ACTIVITY_METRICS, ACTIVITY_RANGES } from "./activity-range"

let api: ApiProcess
let fx: Fixtures
let leftovers = -1
const connections: SseConnection[] = []

beforeAll(async () => {
  api = await startApi()
  fx = await createFixtures()
  await getDb()
    .update(users)
    .set({ role: "admin" })
    .where(eq(users.id, fx.owner.userId))
}, 60_000)

afterAll(async () => {
  for (const connection of connections) connection.close()
  await api?.stop()
  if (fx) {
    await getDb()
      .delete(adminAuditLog)
      .where(like(adminAuditLog.targetId, `${fx.prefix}%`))
    leftovers = await cleanupFixtures(fx.prefix)
  }
  expect(leftovers).toBe(0)
}, 30_000)

const TZ = "America/Sao_Paulo"

const reportShape = z.object({
  range: z.enum(ACTIVITY_RANGES),
  metric: z.enum(ACTIVITY_METRICS),
  starts: z.array(z.number()),
  end: z.number(),
  counts: z.array(z.number().nullable()),
  previous: z.array(z.number()),
  total: z.number(),
  previousTotal: z.number(),
  metrics: z.array(
    z.object({
      metric: z.enum(ACTIVITY_METRICS),
      total: z.number(),
      previousTotal: z.number(),
    })
  ),
})

test("a signed-in person who is not an admin gets 404 everywhere, an anonymous one 401", async () => {
  const paths = [
    "/api/admin/users",
    `/api/admin/activity?range=7d&tz=${TZ}`,
    "/api/admin/activity/stream",
  ]
  for (const path of paths) {
    const refused = await call(api, fx.member, "GET", path)
    expect(refused.status).toBe(404)
    expect(refused.json).toMatchObject({ code: "NOT_FOUND" })

    const response = await fetch(`${api.base}${path}`)
    expect(response.status).toBe(401)
    await response.body?.cancel()
  }
  expect(
    (
      await call(
        api,
        fx.member,
        "POST",
        `/api/admin/users/${fx.other.userId}/unban`
      )
    ).status
  ).toBe(404)
})

test("the account list finds an account by its exact address or part of its name, and masks the address", async () => {
  const exact = await call(
    api,
    fx.owner,
    "GET",
    `/api/admin/users?q=${encodeURIComponent(fx.member.email)}`
  )
  expect(exact.status).toBe(200)
  expect(exact.json).toMatchObject({
    users: [{ id: fx.member.userId, isAdmin: false, isMe: false, ban: null }],
    total: 1,
  })
  expect(exact.text).not.toContain(fx.member.email)

  // A fragment of an address finds nothing: the list is no directory.
  const fragment = await call(
    api,
    fx.owner,
    "GET",
    `/api/admin/users?q=${encodeURIComponent(`${fx.prefix}-mem@`)}`
  )
  expect(fragment.json).toMatchObject({ users: [], total: 0 })

  const byName = await call(
    api,
    fx.owner,
    "GET",
    "/api/admin/users?q=Realtime%20owner"
  )
  expect(byName.json).toMatchObject({
    users: [{ id: fx.owner.userId, isAdmin: true, isMe: true }],
  })
})

test("admins are never the target of an action, and lifting a ban is logged without leaking the address", async () => {
  const onAdmin = await call(
    api,
    fx.owner,
    "POST",
    `/api/admin/users/${fx.owner.userId}/unban`
  )
  expect(onAdmin.status).toBe(403)
  expect(onAdmin.json).toMatchObject({ code: "CANNOT_ACT_ON_ADMIN" })

  const missing = await call(
    api,
    fx.owner,
    "POST",
    `/api/admin/users/${fx.prefix}-nobody/unban`
  )
  expect(missing.status).toBe(404)

  await getDb()
    .update(users)
    .set({ banned: true, banReason: "teste" })
    .where(eq(users.id, fx.member.userId))
  const listed = await call(
    api,
    fx.owner,
    "GET",
    `/api/admin/users?q=${encodeURIComponent(fx.member.email)}`
  )
  expect(listed.json).toMatchObject({
    users: [{ ban: { reason: "teste", expiresAt: null } }],
  })

  const lifted = await call(
    api,
    fx.owner,
    "POST",
    `/api/admin/users/${fx.member.userId}/unban`
  )
  expect(lifted.status).toBe(200)
  const [entry] = await getDb()
    .select()
    .from(adminAuditLog)
    .where(eq(adminAuditLog.targetId, fx.member.userId))
  expect(entry).toMatchObject({
    action: "user.unban",
    actorId: fx.owner.userId,
  })
  expect(entry?.targetLabel).not.toContain(fx.member.email)
})

test("the activity report answers every metric and range with the same shape, and counts what the fixtures just created", async () => {
  for (const metric of ACTIVITY_METRICS) {
    const res = await call(
      api,
      fx.owner,
      "GET",
      `/api/admin/activity?range=24h&metric=${metric}&tz=${TZ}`
    )
    expect(res.status).toBe(200)
    const report = reportShape.parse(res.json)
    expect(report.metric).toBe(metric)
    expect(report.counts).toHaveLength(report.starts.length)
    expect(report.metrics.map((row) => row.metric)).toEqual([
      ...ACTIVITY_METRICS,
    ])
    // The series adds up to the headline, except for people, who count once.
    if (metric !== "active") {
      const sum = report.counts.reduce<number>((a, n) => a + (n ?? 0), 0)
      expect(sum).toBe(report.total)
    }
  }

  const accounts = reportShape.parse(
    (
      await call(
        api,
        fx.owner,
        "GET",
        `/api/admin/activity?range=today&metric=accounts&tz=${TZ}`
      )
    ).json
  )
  // The fixtures inserted three accounts and two workspaces a moment ago.
  expect(accounts.total).toBeGreaterThanOrEqual(3)
  const workspaces = accounts.metrics.find((row) => row.metric === "workspaces")
  expect(workspaces?.total).toBeGreaterThanOrEqual(2)
  const active = accounts.metrics.find((row) => row.metric === "active")
  expect(active?.total).toBeGreaterThanOrEqual(1)

  for (const range of ACTIVITY_RANGES) {
    const res = await call(
      api,
      fx.owner,
      "GET",
      `/api/admin/activity?range=${range}&tz=${TZ}`
    )
    expect(res.status).toBe(200)
    // The metric defaults to the new accounts.
    expect(reportShape.parse(res.json).metric).toBe("accounts")
  }

  const badZone = await call(
    api,
    fx.owner,
    "GET",
    "/api/admin/activity?range=7d&tz=Mars/Olympus"
  )
  expect(badZone.status).toBe(400)
  const badMetric = await call(
    api,
    fx.owner,
    "GET",
    `/api/admin/activity?range=7d&metric=events&tz=${TZ}`
  )
  expect(badMetric.status).toBe(400)
})

test("the live stream tells admins something happened, from a workspace change or an account event", async () => {
  const stream = await connectSse(
    `${api.base}/api/admin/activity/stream`,
    fx.owner.cookie
  )
  connections.push(stream)
  expect(stream.status).toBe(200)
  expect(stream.headers.get("content-type")).toContain("text/event-stream")
  await stream.waitFor((frame) => frame.event === "ready", 5_000)

  // A workspace change made through the API.
  const mark = stream.frames.length
  const renamed = await call(
    api,
    fx.owner,
    "PATCH",
    "/api/workspaces/owner-label",
    { workspace: fx.w1, body: { label: "Admin ao vivo" } }
  )
  expect(renamed.status).toBe(200)
  const frame = await stream.waitFor(
    (candidate) => candidate.event === "activity",
    3_000,
    mark
  )
  // Nothing but the time: no workspace, person or action.
  expect(Object.keys(z.object({ at: z.number() }).parse(frame.data))).toEqual([
    "at",
  ])

  // Something outside every workspace (a new account, a sign-in).
  const next = stream.frames.length
  await Bun.sleep(2_100)
  await publishActivity()
  await stream.waitFor(
    (candidate) => candidate.event === "activity",
    3_000,
    next
  )
  stream.close()
}, 30_000)
