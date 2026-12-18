import { describe, expect, test } from "bun:test"

import { decryptSecret, encryptSecret, signState, verifyState } from "./crypto"

const SECRET = "a-secret-that-is-at-least-32-characters-long"

describe("secrets at rest", () => {
  test("round trip, and every blob is different", async () => {
    const one = await encryptSecret("ghu_token", "user-tokens", SECRET)
    const two = await encryptSecret("ghu_token", "user-tokens", SECRET)
    expect(one).not.toContain("ghu_token")
    expect(one).not.toBe(two)
    expect(await decryptSecret(one, "user-tokens", SECRET)).toBe("ghu_token")
  })

  test("a blob opens only for its purpose and its key", async () => {
    const blob = await encryptSecret("pem", "app-secrets", SECRET)
    expect(decryptSecret(blob, "user-tokens", SECRET)).rejects.toThrow()
    expect(
      decryptSecret(blob, "app-secrets", `${SECRET}-other`)
    ).rejects.toThrow()
  })

  test("a changed or malformed blob is refused", async () => {
    const blob = await encryptSecret("pem", "app-secrets", SECRET)
    const flipped = `${blob.slice(0, -2)}${blob.endsWith("AA") ? "BB" : "AA"}`
    expect(decryptSecret(flipped, "app-secrets", SECRET)).rejects.toThrow()
    expect(decryptSecret("nonsense", "app-secrets", SECRET)).rejects.toThrow()
  })
})

describe("signed state", () => {
  const now = 1_700_000_000_000

  test("passes for the same person and flow, carrying its data", async () => {
    const state = await signState(
      {
        purpose: "install",
        userId: "u1",
        organizationId: "org1",
        returnTo: "/settings/workspace",
      },
      { secret: SECRET, now }
    )
    const checked = await verifyState(
      state,
      { purpose: "install", userId: "u1" },
      { secret: SECRET, now: now + 1000 }
    )
    expect(checked.ok).toBe(true)
    if (checked.ok) {
      expect(checked.payload.o).toBe("org1")
      expect(checked.payload.r).toBe("/settings/workspace")
    }
  })

  test("refuses another person, another flow, a forgery and an old one", async () => {
    const state = await signState(
      { purpose: "oauth", userId: "u1" },
      { secret: SECRET, now }
    )
    const options = { secret: SECRET, now: now + 1000 }
    expect(
      await verifyState(state, { purpose: "oauth", userId: "u2" }, options)
    ).toEqual({ ok: false, reason: "invalid" })
    expect(
      await verifyState(state, { purpose: "install", userId: "u1" }, options)
    ).toEqual({ ok: false, reason: "invalid" })
    expect(
      await verifyState(
        `${state}x`,
        { purpose: "oauth", userId: "u1" },
        options
      )
    ).toEqual({ ok: false, reason: "invalid" })
    expect(
      await verifyState(undefined, { purpose: "oauth", userId: "u1" }, options)
    ).toEqual({ ok: false, reason: "invalid" })
    expect(
      await verifyState(
        state,
        { purpose: "oauth", userId: "u1" },
        { secret: SECRET, now: now + 11 * 60 * 1000 }
      )
    ).toEqual({ ok: false, reason: "expired" })
  })
})
