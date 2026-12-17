import { describe, expect, test } from "bun:test"
import { z } from "zod"

import {
  challengeRateBlock,
  judgePasskeyChallenge,
  parseTransports,
  passkeyChallengeBucket,
  passkeyGrantIdentifier,
  proofOf,
  relyingParty,
  withProof,
} from "./passkey-confirmation"

const now = new Date("2026-12-02T12:00:00Z")

const assertion = {
  id: "credential-id",
  rawId: "credential-id",
  type: "public-key",
  response: {
    clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uZ2V0In0",
    authenticatorData: "SZYN5YgOjGh0NBcPZHZgW4_krrmihjLHmVzzuoMdl2M",
    signature: "MEUCIQ",
  },
  clientExtensionResults: {},
}

const schema = withProof({ plan: z.array(z.string()) })

const secondsAgo = (seconds: number) => new Date(now.getTime() - seconds * 1000)

function apiCodeOf(parsed: ReturnType<typeof schema.safeParse>) {
  const issue = parsed.error?.issues[0]
  return issue?.code === "custom" ? issue.params?.apiCode : undefined
}

const rejects = (passkey: unknown) =>
  !schema.safeParse({ plan: [], passkey }).success

describe("identifiers", () => {
  test("a grant is bound to the session", () => {
    expect(passkeyGrantIdentifier("s1")).toBe("passkey-grant:s1")
  })

  test("challenge requests of a user share one bucket", () => {
    expect(passkeyChallengeBucket("u1")).toBe("passkey-challenge:u1")
  })
})

describe("relyingParty", () => {
  test("uses the hostname as id and the origin as the only origin", () => {
    expect(relyingParty("http://localhost:5173/app")).toEqual({
      rpID: "localhost",
      origin: "http://localhost:5173",
    })
    expect(relyingParty("https://tracker.muller.sh")).toEqual({
      rpID: "tracker.muller.sh",
      origin: "https://tracker.muller.sh",
    })
  })
})

describe("judgePasskeyChallenge", () => {
  test("is good before the expiry", () => {
    expect(
      judgePasskeyChallenge({
        expiresAt: new Date(now.getTime() + 1000),
        now,
      })
    ).toBe("ok")
  })

  test("is expired at and after the expiry", () => {
    expect(judgePasskeyChallenge({ expiresAt: now, now })).toBe("expired")
    expect(
      judgePasskeyChallenge({
        expiresAt: new Date(now.getTime() - 1000),
        now,
      })
    ).toBe("expired")
  })
})

describe("challengeRateBlock", () => {
  test("blocks the eleventh in a minute until the oldest ages out", () => {
    const requestedAt = Array.from({ length: 10 }, (_, i) => secondsAgo(50 - i))
    expect(challengeRateBlock({ requestedAt, now })).toBe(10)
  })

  test("ignores requests outside the window", () => {
    const requestedAt = Array.from({ length: 10 }, () => secondsAgo(120))
    expect(challengeRateBlock({ requestedAt, now })).toBeNull()
  })
})

describe("parseTransports", () => {
  test("splits the stored list and drops what is unknown", () => {
    expect(parseTransports("internal,hybrid,bogus")).toEqual([
      "internal",
      "hybrid",
    ])
  })

  test("is undefined for empty values", () => {
    expect(parseTransports("")).toBeUndefined()
    expect(parseTransports(null)).toBeUndefined()
    expect(parseTransports("bogus")).toBeUndefined()
  })
})

describe("withProof", () => {
  test("accepts a passkey alone, keeping unknown fields", () => {
    const parsed = schema.safeParse({
      plan: [],
      passkey: { ...assertion, extra: "kept" },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.passkey).toMatchObject({ extra: "kept" })
    }
  })

  test("refuses both, flagged INVALID_PROOF", () => {
    const parsed = schema.safeParse({
      plan: [],
      code: "123456",
      passkey: assertion,
    })
    expect(parsed.success).toBe(false)
    expect(apiCodeOf(parsed)).toBe("INVALID_PROOF")
  })

  test("refuses neither, flagged INVALID_PROOF", () => {
    const parsed = schema.safeParse({ plan: [] })
    expect(parsed.success).toBe(false)
    expect(apiCodeOf(parsed)).toBe("INVALID_PROOF")
  })

  test("still validates the code's shape", () => {
    expect(schema.safeParse({ plan: [], code: "12" }).success).toBe(false)
  })

  test("caps and checks the passkey", () => {
    expect(rejects({ ...assertion, type: "other" })).toBe(true)
    expect(rejects({ ...assertion, id: "x".repeat(2000) })).toBe(true)
    expect(rejects({ ...assertion, response: "nope" })).toBe(true)
    expect(
      rejects({
        ...assertion,
        response: { ...assertion.response, signature: "x".repeat(5000) },
      })
    ).toBe(true)
  })
})

describe("proofOf", () => {
  test("throws when the body skipped validation", () => {
    expect(() => proofOf({})).toThrow()
  })
})
