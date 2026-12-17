import { describe, expect, test } from "bun:test"

import {
  formatPasskeyAddedAt,
  passkeyAddedHtml,
  passkeyAddedText,
} from "./passkey-added-email"

const addedAt = new Date("2026-12-02T15:30:00Z")

describe("passkey added notice", () => {
  test("keeps control characters out of the plain-text name", () => {
    const text = passkeyAddedText({ name: "Mac\r\nBcc: x@y.z", addedAt })
    expect(text).toContain("Nome: Mac  Bcc: x@y.z\n")
    expect(text).not.toContain("\r")
  })

  test("formats the date in Brasília time", () => {
    expect(formatPasskeyAddedAt(addedAt)).toContain("12:30")
  })

  test("escapes the passkey name in the HTML", () => {
    const html = passkeyAddedHtml({ name: '<img src="x">', addedAt })
    expect(html).not.toContain("<img")
    expect(html).toContain("&lt;img")
  })
})
