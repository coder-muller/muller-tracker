import { describe, expect, test } from "bun:test"

import {
  INVITE_EMAILS_PER_USER_WINDOW,
  INVITE_EMAILS_PER_WINDOW,
  remainingUserInviteEmails,
  inviteLimitRetryAfter,
  isValidEmail,
  maskEmail,
  normalizeEmails,
  remainingInviteEmails,
  resendBlock,
} from "./invitations"
import { resolveStatus } from "./public-invitation-routes"
import { validateWorkspaceFields } from "./workspace-input"

describe("resend limits", () => {
  const now = new Date("2026-12-02T12:00:00Z")
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000)

  test("waits 60 seconds after the invitation's last email", () => {
    expect(
      resendBlock({
        now,
        invitationSentAt: [ago(20)],
        workspaceSentAt: [ago(20)],
      })
    ).toEqual({ code: "COOLDOWN", retryAfter: 40 })
    expect(
      resendBlock({
        now,
        invitationSentAt: [ago(60)],
        workspaceSentAt: [ago(60)],
      })
    ).toBeNull()
    expect(
      resendBlock({ now, invitationSentAt: [], workspaceSentAt: [] })
    ).toBeNull()
  })

  test("caps the workspace at 100 emails per 24 hours", () => {
    const full = Array.from({ length: INVITE_EMAILS_PER_WINDOW }, (_, i) =>
      ago(3600 + i)
    )
    // The oldest of them (3600 + 99 seconds ago) frees a slot 24h after it.
    expect(
      resendBlock({ now, invitationSentAt: [], workspaceSentAt: full })
    ).toEqual({
      code: "INVITE_LIMIT",
      retryAfter: 86_400 - 3699,
      scope: "workspace",
    })
    expect(
      resendBlock({ now, invitationSentAt: [], workspaceSentAt: full.slice(1) })
    ).toBeNull()
    expect(remainingInviteEmails(full, now)).toBe(0)
    expect(remainingInviteEmails(full.slice(10), now)).toBe(10)
  })

  test("caps the sender at 200 emails per 24 hours across workspaces", () => {
    const full = Array.from({ length: INVITE_EMAILS_PER_USER_WINDOW }, (_, i) =>
      ago(3600 + i)
    )
    expect(
      resendBlock({
        now,
        invitationSentAt: [],
        workspaceSentAt: [],
        userSentAt: full,
      })
    ).toEqual({
      code: "INVITE_LIMIT",
      retryAfter: 86_400 - 3799,
      scope: "user",
    })
    expect(remainingUserInviteEmails(full, now)).toBe(0)
    expect(remainingUserInviteEmails(full.slice(10), now)).toBe(10)
  })

  test("emails older than a day stop counting", () => {
    const old = Array.from({ length: INVITE_EMAILS_PER_WINDOW }, () =>
      ago(86_401)
    )
    expect(remainingInviteEmails(old, now)).toBe(INVITE_EMAILS_PER_WINDOW)
    expect(inviteLimitRetryAfter(old, now, 20)).toBe(0)
  })

  test("a batch needs room for all its emails", () => {
    const used = Array.from({ length: 95 }, (_, i) => ago(100 + i))
    expect(inviteLimitRetryAfter(used, now, 5)).toBe(0)
    // Six emails need the oldest one to age out.
    expect(inviteLimitRetryAfter(used, now, 6)).toBe(86_400 - 194)
  })
})

describe("normalizeEmails", () => {
  test("lowercases, trims and dedupes in first-seen order", () => {
    expect(
      normalizeEmails([" A@x.com", "b@x.com", "a@X.com", "", "  "])
    ).toEqual(["a@x.com", "b@x.com"])
  })

  test("keeps invalid addresses so they can be reported", () => {
    expect(normalizeEmails(["nope"])).toEqual(["nope"])
    expect(isValidEmail("nope")).toBe(false)
    expect(isValidEmail("a@b.co")).toBe(true)
  })
})

describe("maskEmail", () => {
  test("shows the first letter and the domain", () => {
    expect(maskEmail("guilherme@gmail.com")).toBe("g•••@gmail.com")
  })

  test("never throws on odd input", () => {
    expect(maskEmail("x")).toBe("•••")
    expect(maskEmail("@x.com")).toBe("•••")
  })
})

describe("resolveStatus", () => {
  const now = new Date("2026-12-02T12:00:00Z")

  test("pending until the expiry passes", () => {
    expect(
      resolveStatus("pending", new Date("2026-12-09T12:00:00Z"), now)
    ).toBe("pending")
    expect(
      resolveStatus("pending", new Date("2026-12-01T12:00:00Z"), now)
    ).toBe("expired")
  })

  test("finished statuses win over the date", () => {
    for (const status of ["accepted", "rejected", "canceled"] as const) {
      expect(resolveStatus(status, new Date("2020-01-01T00:00:00Z"), now)).toBe(
        status
      )
    }
  })
})

describe("workspace fields", () => {
  test("checks only the fields that are present", () => {
    expect(() => validateWorkspaceFields(undefined)).not.toThrow()
    expect(() => validateWorkspaceFields({ logo: null })).not.toThrow()
    expect(() => validateWorkspaceFields({ name: "Casa" })).not.toThrow()
    expect(() => validateWorkspaceFields({ name: "   " })).toThrow()
    expect(() => validateWorkspaceFields({ name: "x".repeat(61) })).toThrow()
  })
})
