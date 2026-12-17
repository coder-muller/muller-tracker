import { describe, expect, test } from "bun:test"
import { Hono } from "hono"

import { createWriteRateLimiter, writeRateLimit } from "./write-rate-limit"

function clock(start = 1_000_000) {
  let now = start
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe("createWriteRateLimiter", () => {
  test("allows up to max inside the window, then blocks", () => {
    const time = clock()
    const limiter = createWriteRateLimiter({ max: 3, now: time.now })
    expect(limiter.check("u1").allowed).toBe(true)
    expect(limiter.check("u1").allowed).toBe(true)
    expect(limiter.check("u1").allowed).toBe(true)
    expect(limiter.check("u1").allowed).toBe(false)
  })

  test("keeps users apart", () => {
    const limiter = createWriteRateLimiter({ max: 1, now: clock().now })
    expect(limiter.check("u1").allowed).toBe(true)
    expect(limiter.check("u2").allowed).toBe(true)
    expect(limiter.check("u1").allowed).toBe(false)
  })

  test("slides: the oldest write ages out first and Retry-After says when", () => {
    const time = clock()
    const limiter = createWriteRateLimiter({
      max: 2,
      windowMs: 60_000,
      now: time.now,
    })
    limiter.check("u1")
    time.advance(20_000)
    limiter.check("u1")
    const blocked = limiter.check("u1")
    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: 40 })

    time.advance(40_001)
    expect(limiter.check("u1").allowed).toBe(true)
    expect(limiter.check("u1").allowed).toBe(false)
  })

  test("blocked attempts do not extend the block", () => {
    const time = clock()
    const limiter = createWriteRateLimiter({
      max: 1,
      windowMs: 10_000,
      now: time.now,
    })
    limiter.check("u1")
    for (let i = 0; i < 5; i++) {
      time.advance(1000)
      expect(limiter.check("u1").allowed).toBe(false)
    }
    time.advance(5001)
    expect(limiter.check("u1").allowed).toBe(true)
  })

  test("sweeps idle keys so memory stays bounded", () => {
    const time = clock()
    const limiter = createWriteRateLimiter({
      max: 5,
      windowMs: 1000,
      maxKeys: 1000,
      now: time.now,
    })
    for (let i = 0; i < 50; i++) limiter.check(`u${i}`)
    expect(limiter.size()).toBe(50)
    time.advance(2000)
    limiter.check("fresh")
    expect(limiter.size()).toBe(1)
  })

  test("never tracks more than maxKeys", () => {
    const limiter = createWriteRateLimiter({ maxKeys: 10, now: clock().now })
    for (let i = 0; i < 100; i++) limiter.check(`u${i}`)
    expect(limiter.size()).toBeLessThanOrEqual(10)
  })
})

function build(max: number, userId: string | null = "u1") {
  const limiter = createWriteRateLimiter({ max, now: clock().now })
  return new Hono()
    .use(writeRateLimit(limiter, async () => userId ?? undefined))
    .all("/x", (c) => c.json({ ok: true }))
}

describe("writeRateLimit middleware", () => {
  test("answers 429 JSON with Retry-After once a user is over", async () => {
    const app = build(2)
    expect((await app.request("/x", { method: "POST" })).status).toBe(200)
    expect((await app.request("/x", { method: "PATCH" })).status).toBe(200)
    const res = await app.request("/x", { method: "DELETE" })
    expect(res.status).toBe(429)
    expect(res.headers.get("Retry-After")).toBe("60")
    expect(await res.json()).toEqual({
      message: "Too Many Requests",
      code: "RATE_LIMITED",
    })
  })

  test("never limits reads", async () => {
    const app = build(1)
    const statuses = await Promise.all(
      Array.from({ length: 5 }, async () => (await app.request("/x")).status)
    )
    expect(statuses).toEqual([200, 200, 200, 200, 200])
  })

  test("lets requests without a session through for the route to refuse", async () => {
    const app = build(1, null)
    const statuses = await Promise.all(
      Array.from(
        { length: 3 },
        async () => (await app.request("/x", { method: "POST" })).status
      )
    )
    expect(statuses).toEqual([200, 200, 200])
  })
})
