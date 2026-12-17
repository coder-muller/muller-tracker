import { beforeAll, describe, expect, test } from "bun:test"

import { app } from "./app"

describe("session required", () => {
  // Without a cookie better-auth answers before touching the database, but the
  // instance still needs a valid env to be created.
  beforeAll(() => {
    process.env.DATABASE_URL ??= "postgres://user:password@localhost:5432/test"
    process.env.BETTER_AUTH_SECRET ??=
      "test-secret-with-at-least-32-characters!!"
    process.env.BETTER_AUTH_URL ??= "http://localhost:5173"
    process.env.R2_ACCOUNT_ID ??= "test-account"
    process.env.R2_ACCESS_KEY_ID ??= "test-key"
    process.env.R2_SECRET_ACCESS_KEY ??= "test-secret"
    process.env.R2_BUCKET ??= "test-bucket"
  })

  const routes: [string, string][] = [
    ["GET", "/api/workspaces/current"],
    ["DELETE", "/api/workspaces/current"],
    ["POST", "/api/workspaces/transfer-ownership"],
    ["GET", "/api/workspaces/members"],
    ["PATCH", "/api/workspaces/members/m1"],
    ["DELETE", "/api/workspaces/members/m1"],
    ["POST", "/api/workspaces/invitations"],
    ["POST", "/api/workspaces/invitations/i1/resend"],
    ["DELETE", "/api/workspaces/invitations/i1"],
    ["PUT", "/api/workspaces/members/m1/access"],
    ["PATCH", "/api/workspaces/owner-label"],
    ["POST", "/api/account/confirmation-code"],
    ["GET", "/api/account/owned-workspaces"],
    ["DELETE", "/api/account"],
    ["POST", "/api/account/photo/upload-url"],
    ["PUT", "/api/account/photo"],
    ["DELETE", "/api/account/photo"],
    ["POST", "/api/workspaces/logo/upload-url"],
    ["PUT", "/api/workspaces/logo"],
    ["DELETE", "/api/workspaces/logo"],
    [
      "GET",
      "/api/images/users/u1/avatar/2b1f0c52-4b0e-4d6a-8f55-0d8a7b1c9e11.webp",
    ],
  ]

  test.each(routes)(
    "%s %s answers 401 without a session",
    async (method, path) => {
      const res = await app.request(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : "{}",
      })
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({
        code: "UNAUTHORIZED",
        message: "Unauthorized",
      })
    }
  )

  test.each([
    ["GET", "/api/me"],
    ["GET", "/api/account/owned-workspaces"],
    ["DELETE", "/api/account"],
    ["GET", "/api/workspaces/members"],
    ["GET", "/api/workspaces/realtime"],
    ["GET", "/api/admin/users"],
  ])("%s %s is never cached, errors included", async (method, path) => {
    const res = await app.request(path, { method })
    expect(res.status).toBe(401)
    expect(res.headers.get("Cache-Control")).toBe("no-store")
  })
})

describe("auth mount", () => {
  test("rejects non GET/POST methods without touching the auth instance", async () => {
    const res = await app.request("/api/auth/sign-in/email", {
      method: "DELETE",
    })
    expect(res.status).toBe(404)
  })
})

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
