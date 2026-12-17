import { describe, expect, test } from "bun:test"
import { APIError } from "better-auth/api"

import {
  checkUserName,
  normalizeUserName,
  USER_NAME_MAX_LENGTH,
} from "./user-name"

function codeOf(run: () => unknown) {
  try {
    run()
  } catch (error) {
    if (error instanceof APIError) {
      return { status: error.statusCode, body: error.body }
    }
    throw error
  }
  return undefined
}

describe("normalizeUserName", () => {
  test.each([
    ["right-to-left override", "Ana\u202EMaria"],
    ["bidi isolate", "Ana\u2066Maria\u2069"],
    ["left-to-right mark", "Ana\u200EMaria"],
    ["right-to-left mark", "Ana\u200FMaria"],
    ["arabic letter mark", "Ana\u061CMaria"],
    ["zero-width workspace", "Ana\u200BMaria"],
    ["zero-width joiner", "Ana\u200DMaria"],
    ["word joiner", "Ana\u2060Maria"],
    ["byte order mark", "\uFEFFAna"],
    ["tab", "Ana\tMaria"],
    ["newline", "Ana\nMaria"],
  ])("rejects %s", (_label, name) => {
    expect(codeOf(() => normalizeUserName(name))?.status).toBe(400)
  })

  test("trims and collapses whitespace runs", () => {
    expect(normalizeUserName("  Ana   Maria  Souza ")).toBe("Ana Maria Souza")
  })

  test("keeps accents and emoji", () => {
    expect(normalizeUserName("José 🙂")).toBe("José 🙂")
  })

  test("accepts exactly the cap", () => {
    const name = "a".repeat(USER_NAME_MAX_LENGTH)
    expect(normalizeUserName(name)).toBe(name)
  })

  test("rejects over the cap with INVALID_NAME", () => {
    const result = codeOf(() =>
      normalizeUserName("a".repeat(USER_NAME_MAX_LENGTH + 1))
    )
    expect(result?.status).toBe(400)
    expect(result?.body?.code).toBe("INVALID_NAME")
  })

  test("rejects empty and blank names", () => {
    expect(codeOf(() => normalizeUserName(""))?.body?.code).toBe("INVALID_NAME")
    expect(codeOf(() => normalizeUserName("  \t "))?.body?.code).toBe(
      "INVALID_NAME"
    )
  })

  test("rejects control characters, even ones whitespace would hide", () => {
    for (const name of [
      "Ana\nSouza",
      "Ana\u0000",
      "Ana\u001b[31m",
      "A\u007fb",
    ]) {
      expect(codeOf(() => normalizeUserName(name))?.body?.code).toBe(
        "INVALID_NAME"
      )
    }
  })

  test("rejects non-strings", () => {
    expect(codeOf(() => normalizeUserName(42))?.body?.code).toBe("INVALID_NAME")
    expect(codeOf(() => normalizeUserName(null))?.body?.code).toBe(
      "INVALID_NAME"
    )
  })
})

describe("checkUserName", () => {
  test("lets writes without a name through", () => {
    expect(checkUserName({ image: null })).toBeUndefined()
  })

  test("leaves a clean name alone", () => {
    expect(checkUserName({ name: "Ana" })).toBeUndefined()
  })

  test("returns the row with the normalized name", () => {
    expect(checkUserName({ name: " Ana  Souza ", email: "a@b.c" })).toEqual({
      data: { name: "Ana Souza", email: "a@b.c" },
    })
  })
})
