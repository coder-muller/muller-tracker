import { describe, expect, test } from "bun:test"
import { APIError } from "better-auth/api"

import {
  assertSignInAllowed,
  isCredentialFailure,
  MAX_SIGN_IN_FAILURES,
  recordSignInFailure,
  SIGN_IN_FAILURE_WINDOW_MS,
  signInFailureBucket,
  throttleRetryAfter,
  type FailureStore,
} from "./sign-in-throttle"

function memoryStore() {
  const rows: { bucket: string; at: Date }[] = []
  const store: FailureStore = {
    failuresSince: async (bucket, since) =>
      rows
        .filter((row) => row.bucket === bucket && row.at > since)
        .map((row) => row.at),
    record: async (bucket, now) => {
      rows.push({ bucket, at: now })
    },
  }
  return store
}

const NOW = new Date("2026-01-01T12:00:00Z")
const ago = (ms: number) => new Date(NOW.getTime() - ms)

async function failTimes(store: FailureStore, email: string, count: number) {
  await Promise.all(
    Array.from({ length: count }, () =>
      recordSignInFailure(email, store, ago(1000))
    )
  )
}

describe("signInFailureBucket", () => {
  test("ignores case and surrounding workspaces", () => {
    expect(signInFailureBucket(" Ana@Example.COM ")).toBe(
      signInFailureBucket("ana@example.com")
    )
  })
})

describe("assertSignInAllowed", () => {
  test("allows an address under the cap", async () => {
    const store = memoryStore()
    await failTimes(store, "a@example.com", MAX_SIGN_IN_FAILURES - 1)
    await assertSignInAllowed("a@example.com", store, NOW)
  })

  test("rejects with a 429 in better-auth's rate limit shape at the cap", async () => {
    const store = memoryStore()
    await failTimes(store, "A@example.com", MAX_SIGN_IN_FAILURES)
    const error = await assertSignInAllowed(" a@example.com", store, NOW).then(
      () => undefined,
      (e: unknown) => e
    )
    expect(error).toBeInstanceOf(APIError)
    if (!(error instanceof APIError)) return
    expect(error.statusCode).toBe(429)
    expect(error.body?.message).toBe(
      "Too many requests. Please try again later."
    )
    expect(
      Number(new Headers(error.headers).get("X-Retry-After"))
    ).toBeGreaterThan(0)
  })

  test("does not touch other addresses", async () => {
    const store = memoryStore()
    await failTimes(store, "a@example.com", MAX_SIGN_IN_FAILURES)
    await assertSignInAllowed("b@example.com", store, NOW)
  })

  test("forgets failures older than the window", async () => {
    const store = memoryStore()
    await Promise.all(
      Array.from({ length: MAX_SIGN_IN_FAILURES }, () =>
        recordSignInFailure(
          "a@example.com",
          store,
          ago(SIGN_IN_FAILURE_WINDOW_MS + 1000)
        )
      )
    )
    await assertSignInAllowed("a@example.com", store, NOW)
  })
})

describe("throttleRetryAfter", () => {
  test("is 0 under the cap", () => {
    expect(throttleRetryAfter([ago(1000)], NOW)).toBe(0)
  })

  test("waits until the failure blocking the next attempt ages out", () => {
    const failures = Array.from({ length: MAX_SIGN_IN_FAILURES }, (_, i) =>
      ago(60_000 - i * 1000)
    )
    // The oldest is 60s old: 15 min window leaves 14 min.
    expect(throttleRetryAfter(failures, NOW)).toBe(14 * 60)
  })
})

describe("isCredentialFailure", () => {
  test("counts a wrong email or password only", () => {
    expect(
      isCredentialFailure(
        new APIError("UNAUTHORIZED", { code: "INVALID_EMAIL_OR_PASSWORD" })
      )
    ).toBe(true)
    expect(
      isCredentialFailure(
        new APIError("FORBIDDEN", { code: "EMAIL_NOT_VERIFIED" })
      )
    ).toBe(false)
    expect(isCredentialFailure(undefined)).toBe(false)
  })
})
