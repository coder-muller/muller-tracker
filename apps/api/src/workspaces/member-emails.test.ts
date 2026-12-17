import { describe, expect, test } from "bun:test"

import { canSeeMemberEmails, visibleEmail } from "./member-emails"
import { ALL_PERMISSIONS } from "./shared"

describe("canSeeMemberEmails", () => {
  test("is true for anyone who manages members or invitations", () => {
    expect(canSeeMemberEmails({ member: ["update"] })).toBe(true)
    expect(canSeeMemberEmails({ member: ["delete"] })).toBe(true)
    expect(canSeeMemberEmails({ invitation: ["create"] })).toBe(true)
    expect(canSeeMemberEmails({ invitation: ["cancel"] })).toBe(true)
    expect(canSeeMemberEmails(ALL_PERMISSIONS)).toBe(true)
  })

  test("is false for everyone else", () => {
    expect(canSeeMemberEmails({})).toBe(false)
    expect(canSeeMemberEmails({ audit: ["read"] })).toBe(false)
    expect(canSeeMemberEmails({ member: [], invitation: [] })).toBe(false)
  })
})

describe("visibleEmail", () => {
  test("masks unless revealed or the caller's own", () => {
    expect(visibleEmail("ana@x.com", { reveal: false })).toBe("a•••@x.com")
    expect(visibleEmail("ana@x.com", { reveal: true })).toBe("ana@x.com")
    expect(visibleEmail("ana@x.com", { reveal: false, own: true })).toBe(
      "ana@x.com"
    )
  })
})
