import { describe, expect, test } from "bun:test"

import {
  isValidPasskeyName,
  PASSKEY_NAME_MAX_LENGTH,
  sanitizePasskeyName,
} from "./passkey-name"

describe("isValidPasskeyName", () => {
  test("accepts ordinary names, accents and the length limit", () => {
    expect(isValidPasskeyName("MacBook do Gui")).toBe(true)
    expect(isValidPasskeyName("a".repeat(PASSKEY_NAME_MAX_LENGTH))).toBe(true)
  })

  test("rejects names over the limit", () => {
    expect(isValidPasskeyName("a".repeat(PASSKEY_NAME_MAX_LENGTH + 1))).toBe(
      false
    )
  })

  test("rejects control characters", () => {
    for (const name of ["a\nb", "a\rb", "a\u0000b", "a\tb", "a\u007Fb"]) {
      expect(isValidPasskeyName(name)).toBe(false)
    }
  })
})

describe("sanitizePasskeyName", () => {
  test("strips control characters and caps the length", () => {
    expect(sanitizePasskeyName("Mac\r\nBcc: x")).toBe("Mac  Bcc: x")
    expect(sanitizePasskeyName("a".repeat(100))).toHaveLength(
      PASSKEY_NAME_MAX_LENGTH
    )
  })
})
