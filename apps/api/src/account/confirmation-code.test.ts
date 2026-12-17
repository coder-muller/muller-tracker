import { describe, expect, test } from "bun:test"

import {
  CONFIRMATION_COOLDOWN_SECONDS,
  CONFIRMATION_MAX_ATTEMPTS,
  confirmationIdentifier,
  cooldownRemainingSeconds,
  decodeStoredCode,
  encodeStoredCode,
  generateConfirmationCode,
  hashConfirmationCode,
  issuanceBlock,
  judgeConfirmationCode,
  shouldDeleteAfter,
} from "./confirmation-code"

const SECRET = "test-secret-with-at-least-32-characters!!"
const identifier = confirmationIdentifier("delete-workspace", "user-1")
const now = new Date("2026-12-02T12:00:00Z")
const later = new Date("2026-12-02T12:10:00Z")

function stored(code: string, attempts = 0) {
  return encodeStoredCode(
    hashConfirmationCode(SECRET, identifier, code),
    attempts
  )
}

function judge(
  overrides: Partial<Parameters<typeof judgeConfirmationCode>[0]>
) {
  return judgeConfirmationCode({
    stored: stored("123456"),
    expiresAt: later,
    now,
    provided: "123456",
    secret: SECRET,
    identifier,
    ...overrides,
  })
}

describe("code generation", () => {
  test("is always 6 digits, zero padded", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateConfirmationCode()).toMatch(/^\d{6}$/)
    }
  })

  test("identifier is per user and action", () => {
    expect(confirmationIdentifier("delete-account", "u1")).toBe(
      "confirm:delete-account:u1"
    )
  })
})

describe("hashing", () => {
  test("is keyed by secret and identifier", () => {
    const base = hashConfirmationCode(SECRET, identifier, "123456")
    expect(base).toMatch(/^[0-9a-f]{64}$/)
    expect(hashConfirmationCode(SECRET, identifier, "123456")).toBe(base)
    expect(
      hashConfirmationCode(
        "another-secret-another-secret-12",
        identifier,
        "123456"
      )
    ).not.toBe(base)
    expect(
      hashConfirmationCode(SECRET, "confirm:delete-workspace:user-2", "123456")
    ).not.toBe(base)
    expect(hashConfirmationCode(SECRET, identifier, "654321")).not.toBe(base)
  })

  test("an unreadable counter counts as exhausted", () => {
    expect(decodeStoredCode("abc:oops").attempts).toBe(
      CONFIRMATION_MAX_ATTEMPTS
    )
  })
})

describe("judging an attempt", () => {
  test("accepts the right code", () => {
    expect(judge({})).toBe("ok")
  })

  test("rejects a wrong code, and a code of another length", () => {
    expect(judge({ provided: "000000" })).toBe("wrong")
    expect(judge({ provided: "12345" })).toBe("wrong")
    expect(judge({ provided: "" })).toBe("wrong")
  })

  test("rejects an expired code even when it is right", () => {
    expect(judge({ expiresAt: new Date("2026-12-02T11:59:59Z") })).toBe(
      "expired"
    )
    expect(judge({ expiresAt: now })).toBe("expired")
  })

  test("locks after five attempts, even for the right code", () => {
    expect(judge({ stored: stored("123456", 4) })).toBe("ok")
    expect(judge({ stored: stored("123456", 5) })).toBe("exhausted")
  })
})

describe("cooldown", () => {
  test("counts down from 60 seconds", () => {
    expect(cooldownRemainingSeconds(now, now)).toBe(
      CONFIRMATION_COOLDOWN_SECONDS
    )
    expect(
      cooldownRemainingSeconds(now, new Date(now.getTime() + 15_500))
    ).toBe(45)
    expect(
      cooldownRemainingSeconds(now, new Date(now.getTime() + 60_000))
    ).toBe(0)
    expect(cooldownRemainingSeconds(now, later)).toBe(0)
  })
})

const at = (seconds: number) => new Date(now.getTime() + seconds * 1000)
const row = (attempts: number, createdAt = now) => ({
  value: stored("123456", attempts),
  createdAt,
  expiresAt: later,
})

describe("issuing a new code", () => {
  test("is allowed with nothing on record", () => {
    expect(issuanceBlock({ now, issuedAt: [] })).toBeNull()
  })

  test("waits the cooldown after the latest issuance", () => {
    expect(
      issuanceBlock({ now: at(20), stored: row(0), issuedAt: [now] })
    ).toEqual({ code: "COOLDOWN", retryAfter: 40 })
    expect(
      issuanceBlock({ now: at(60), stored: row(0), issuedAt: [now] })
    ).toBeNull()
  })

  test("the cooldown survives the row being deleted", () => {
    expect(issuanceBlock({ now: at(10), issuedAt: [now] })).toEqual({
      code: "COOLDOWN",
      retryAfter: 50,
    })
  })

  test("an exhausted live code blocks reissuing until it expires", () => {
    expect(
      issuanceBlock({
        now: at(120),
        stored: row(CONFIRMATION_MAX_ATTEMPTS),
        issuedAt: [now],
      })
    ).toEqual({ code: "COOLDOWN", retryAfter: 480 })
  })

  test("an exhausted code that expired no longer blocks", () => {
    expect(
      issuanceBlock({
        now: at(601),
        stored: row(CONFIRMATION_MAX_ATTEMPTS),
        issuedAt: [now],
      })
    ).toBeNull()
  })

  test("caps issuances per hour, independent of the row", () => {
    const issued = [0, 100, 200, 300, 400].map(at)
    const blocked = issuanceBlock({ now: at(500), issuedAt: issued })
    expect(blocked).toEqual({ code: "CODE_LIMIT", retryAfter: 3100 })
    // Four in the hour still pass.
    expect(
      issuanceBlock({ now: at(500), issuedAt: issued.slice(1) })
    ).toBeNull()
    // The oldest ages out of the window.
    expect(issuanceBlock({ now: at(3601), issuedAt: issued })).toBeNull()
  })
})

describe("after an attempt", () => {
  test("only a used or expired code is deleted", () => {
    expect(shouldDeleteAfter("ok")).toBe(true)
    expect(shouldDeleteAfter("expired")).toBe(true)
    expect(shouldDeleteAfter("exhausted")).toBe(false)
    expect(shouldDeleteAfter("wrong")).toBe(false)
  })
})
