import { describe, expect, test } from "bun:test"

import {
  buildImageKey,
  buildImageUrl,
  hasImageSignature,
  newTmpKey,
  parseImageKey,
  parseImageUrl,
  parseTmpKey,
  signingWindow,
  workspacePrefixes,
  tmpKeyFor,
  userPrefixes,
} from "./policy"

const ID = "2b1f0c52-4b0e-4d6a-8f55-0d8a7b1c9e11"

describe("image keys", () => {
  test("parse and rebuild a final key of each slot", () => {
    for (const key of [
      `users/u1/avatar/${ID}.webp`,
      `workspaces/s_1/logo/${ID}.jpg`,
    ]) {
      const parsed = parseImageKey(key)
      expect(parsed).not.toBeNull()
      expect(buildImageKey(parsed!)).toBe(key)
    }
    expect(parseImageKey(`users/u1/avatar/${ID}.webp`)?.slot).toBe("avatar")
    expect(parseImageKey(`workspaces/s1/logo/${ID}.jpg`)?.slot).toBe("logo")
  })

  test.each([
    `users/u1/logo/${ID}.webp`,
    `workspaces/s1/avatar/${ID}.webp`,
    `users/u1/avatar/${ID}.png`,
    `users/u1/avatar/not-a-uuid.webp`,
    `users/../avatar/${ID}.webp`,
    `users/u1/x/avatar/${ID}.webp`,
    `tmp/users/u1/avatar/${ID}.webp`,
    `users/u1/avatar/${ID}.webp/extra`,
    `/users/u1/avatar/${ID}.webp`,
  ])("rejects %s", (key) => {
    expect(parseImageKey(key)).toBeNull()
  })

  test("urls round-trip and ignore anything that is not ours", () => {
    const image = parseImageKey(`users/u1/avatar/${ID}.webp`)!
    expect(buildImageUrl(image)).toBe(`/api/images/users/u1/avatar/${ID}.webp`)
    expect(parseImageUrl(buildImageUrl(image))).toEqual(image)
    expect(parseImageUrl("https://api.dicebear.com/x?seed=a")).toBeNull()
    expect(parseImageUrl(null)).toBeNull()
  })
})

describe("tmp keys", () => {
  test("a new tmp key parses for its own slot and owner only", () => {
    const key = newTmpKey({
      slot: "avatar",
      ownerId: "u1",
      contentType: "image/jpeg",
    })
    expect(key.startsWith("tmp/users/u1/avatar/")).toBe(true)
    expect(key.endsWith(".jpg")).toBe(true)
    expect(parseTmpKey(key, "avatar", "u1")?.extension).toBe("jpg")
    expect(parseTmpKey(key, "avatar", "u2")).toBeNull()
    expect(parseTmpKey(key, "logo", "u1")).toBeNull()
  })

  test("a final key is not a tmp key, and a moved-back image is one", () => {
    expect(parseTmpKey(`users/u1/avatar/${ID}.webp`, "avatar", "u1")).toBeNull()
    const image = parseImageKey(`workspaces/s1/logo/${ID}.webp`)!
    expect(parseTmpKey(tmpKeyFor(image), "logo", "s1")).toEqual(image)
    expect(parseTmpKey(tmpKeyFor(image), "logo", "s2")).toBeNull()
  })

  test("prefixes cover final and tmp objects", () => {
    expect(userPrefixes("u1")).toEqual(["users/u1/", "tmp/users/u1/"])
    expect(workspacePrefixes("s1")).toEqual([
      "workspaces/s1/",
      "tmp/workspaces/s1/",
    ])
  })
})

describe("hasImageSignature", () => {
  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
  ])
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])

  test("accepts matching magic numbers", () => {
    expect(hasImageSignature(webp, "webp")).toBe(true)
    expect(hasImageSignature(jpeg, "jpg")).toBe(true)
  })

  test("rejects a mismatch, a truncated file and other formats", () => {
    expect(hasImageSignature(jpeg, "webp")).toBe(false)
    expect(hasImageSignature(webp, "jpg")).toBe(false)
    expect(hasImageSignature(webp.subarray(0, 8), "webp")).toBe(false)
    expect(
      hasImageSignature(new TextEncoder().encode("<svg></svg>"), "jpg")
    ).toBe(false)
    expect(hasImageSignature(new Uint8Array(), "jpg")).toBe(false)
  })
})

describe("signingWindow", () => {
  test("is stable inside a window and leaves a margin before expiry", () => {
    const a = signingWindow(1_000_000_000_000)
    const b = signingWindow(1_000_000_000_000 + 60_000)
    expect(a.signingDate).toEqual(b.signingDate)
    expect(a.maxAge).toBeGreaterThan(0)
    expect(a.maxAge).toBeLessThanOrEqual(7 * 24 * 3600 - 3600)
  })
})
