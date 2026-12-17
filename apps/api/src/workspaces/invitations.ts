import { z } from "zod"

/**
 * Lowercased, trimmed, deduplicated in first-seen order. Invalid addresses are
 * kept (once) so the caller can report them per email instead of failing the
 * whole batch.
 */
export function normalizeEmails(emails: readonly string[]): string[] {
  return [...new Set(emails.map((email) => email.trim().toLowerCase()))].filter(
    (email) => email.length > 0
  )
}

const emailSchema = z.email()

export function isValidEmail(email: string) {
  return emailSchema.safeParse(email).success
}

export type InviteStatus =
  | "invited"
  | "already_member"
  | "already_invited"
  | "invalid"
  | "failed"

const INVITE_RESEND_COOLDOWN_SECONDS = 60
/** Invitation emails (first sends and resends) one workspace can send per day. */
export const INVITE_EMAILS_PER_WINDOW = 100
/**
 * Invitation emails one person can send per day across all their workspaces, so
 * owning many workspaces does not multiply the per-workspace cap.
 */
export const INVITE_EMAILS_PER_USER_WINDOW = 200
export const INVITE_WINDOW_SECONDS = 24 * 60 * 60

function secondsFrom(now: Date, target: number) {
  return Math.max(1, Math.ceil((target - now.getTime()) / 1000))
}

function inWindow(sentAt: readonly Date[], now: Date) {
  const start = now.getTime() - INVITE_WINDOW_SECONDS * 1000
  return sentAt
    .map((date) => date.getTime())
    .filter((time) => time > start)
    .toSorted((a, b) => a - b)
}

export function remainingInviteEmails(sentAt: readonly Date[], now: Date) {
  return Math.max(0, INVITE_EMAILS_PER_WINDOW - inWindow(sentAt, now).length)
}

export function remainingUserInviteEmails(sentAt: readonly Date[], now: Date) {
  return Math.max(
    0,
    INVITE_EMAILS_PER_USER_WINDOW - inWindow(sentAt, now).length
  )
}

/** Seconds until `needed` more emails fit in a daily cap; 0 if they fit. */
export function inviteLimitRetryAfter(
  sentAt: readonly Date[],
  now: Date,
  needed = 1,
  limit = INVITE_EMAILS_PER_WINDOW
) {
  const times = inWindow(sentAt, now)
  const toFree = times.length + needed - limit
  if (toFree <= 0) return 0
  const frees = times[Math.min(toFree, times.length) - 1] ?? now.getTime()
  return secondsFrom(now, frees + INVITE_WINDOW_SECONDS * 1000)
}

export type ResendBlock =
  | { code: "COOLDOWN"; retryAfter: number }
  | { code: "INVITE_LIMIT"; retryAfter: number; scope: "workspace" | "user" }

/**
 * Whether one invitation may be emailed again: not within a minute of its
 * last email, and not past the workspace's or the sender's daily cap. The cooldown is judged
 * first because it is the one the person can act on right away.
 */
export function resendBlock({
  now,
  invitationSentAt,
  workspaceSentAt,
  userSentAt = [],
}: {
  now: Date
  invitationSentAt: readonly Date[]
  workspaceSentAt: readonly Date[]
  userSentAt?: readonly Date[]
}): ResendBlock | null {
  const last = Math.max(0, ...invitationSentAt.map((date) => date.getTime()))
  if (last > 0) {
    const cooldownEnd = last + INVITE_RESEND_COOLDOWN_SECONDS * 1000
    if (now.getTime() < cooldownEnd) {
      return { code: "COOLDOWN", retryAfter: secondsFrom(now, cooldownEnd) }
    }
  }
  const workspaceRetry = inviteLimitRetryAfter(workspaceSentAt, now)
  if (workspaceRetry > 0) {
    return {
      code: "INVITE_LIMIT",
      retryAfter: workspaceRetry,
      scope: "workspace",
    }
  }
  const userRetry = inviteLimitRetryAfter(
    userSentAt,
    now,
    1,
    INVITE_EMAILS_PER_USER_WINDOW
  )
  return userRetry > 0
    ? { code: "INVITE_LIMIT", retryAfter: userRetry, scope: "user" }
    : null
}

/**
 * Shows enough of an address for its owner to recognise it ("g•••@gmail.com")
 * without handing the full address to whoever holds the link.
 */
export function maskEmail(email: string) {
  const at = email.lastIndexOf("@")
  if (at < 1) return "•••"
  return `${email.slice(0, 1)}•••${email.slice(at)}`
}
