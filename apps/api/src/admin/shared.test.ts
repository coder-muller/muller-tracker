import { describe, expect, test } from "bun:test"

import { isBanActive, maskEmail } from "./shared"

describe("maskEmail", () => {
  test("keeps two letters of a long local part and the domain", () => {
    expect(maskEmail("guilherme@muller.sh")).toBe("gu•••@muller.sh")
  })

  test("keeps one letter of a short local part", () => {
    expect(maskEmail("ana@example.com")).toBe("a•••@example.com")
    expect(maskEmail("x@example.com")).toBe("x•••@example.com")
  })

  test("never splits a character made of two code units", () => {
    expect(maskEmail("😀😀😀😀@example.com")).toBe("😀😀•••@example.com")
  })

  test("uses the last @ for the domain", () => {
    expect(maskEmail('"a@b"@example.com')).toBe('"a•••@example.com')
  })

  test("hides everything when there is no local part", () => {
    expect(maskEmail("@example.com")).toBe("•••")
    expect(maskEmail("not-an-email")).toBe("•••")
  })
})

describe("isBanActive", () => {
  const now = Date.parse("2026-12-05T12:00:00Z")

  test("not banned is never active", () => {
    expect(isBanActive(false, null, now)).toBe(false)
    expect(isBanActive(null, null, now)).toBe(false)
  })

  test("a permanent ban holds", () => {
    expect(isBanActive(true, null, now)).toBe(true)
  })

  test("a dated ban holds until its date", () => {
    expect(isBanActive(true, "2026-12-06T00:00:00Z", now)).toBe(true)
    expect(isBanActive(true, new Date(now), now)).toBe(false)
    expect(isBanActive(true, "2026-12-01T00:00:00Z", now)).toBe(false)
  })
})
