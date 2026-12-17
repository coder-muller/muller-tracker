import { describe, expect, test } from "bun:test"

import { app } from "./app"

describe("health", () => {
  test("answers ok without touching the database", async () => {
    const res = await app.request("/api/health")
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: "ok" })
  })
})

describe("body limit", () => {
  test("a body over 64 KB answers 413", async () => {
    const res = await app.request("/api/health", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "x".repeat(65 * 1024),
    })
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({
      code: "PAYLOAD_TOO_LARGE",
      message: "Request body is too large",
    })
  })
})
