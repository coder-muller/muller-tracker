import { createHmac, randomInt, timingSafeEqual } from "node:crypto"

import { CONFIRMATION_CODE_LENGTH } from "../workspaces/shared"

/**
 * Pure rules of the email code that confirms destructive actions (and the
 * addition of a passkey, which is itself a way into the account). Storage
 * lives in `confirmation-store.ts`; keeping the rules apart lets them be
 * tested without a database.
 */
export const CONFIRMATION_ACTIONS = [
  "delete-account",
  "delete-workspace",
  "transfer-ownership",
  "add-passkey",
  // Removing a passkey takes away a way into the account: a stolen session
  // alone must not be able to do it.
  "delete-passkey",
  // Platform admin actions (`/api/admin/*`): the admin confirms, not the target.
  "ban-user",
  "revoke-user-sessions",
  "remove-user",
] as const

export type ConfirmationAction = (typeof CONFIRMATION_ACTIONS)[number]

export const CONFIRMATION_CODE_TTL_MINUTES = 10
export const CONFIRMATION_MAX_ATTEMPTS = 5
export const CONFIRMATION_COOLDOWN_SECONDS = 60
/** Codes one user can have issued per action inside the window below. */
const CONFIRMATION_MAX_ISSUES = 5
export const CONFIRMATION_ISSUE_WINDOW_SECONDS = 60 * 60

/** One live code per user and action, kept in better-auth's `verifications`. */
export function confirmationIdentifier(
  action: ConfirmationAction,
  userId: string
) {
  return `confirm:${action}:${userId}`
}

export function generateConfirmationCode(): string {
  return String(randomInt(0, 10 ** CONFIRMATION_CODE_LENGTH)).padStart(
    CONFIRMATION_CODE_LENGTH,
    "0"
  )
}

/**
 * Keyed HMAC so a leaked table cannot be brute-forced offline (a 6-digit
 * workspace is tiny); the identifier is part of the input so a code never
 * verifies for another user or action.
 */
export function hashConfirmationCode(
  secret: string,
  identifier: string,
  code: string
) {
  return createHmac("sha256", secret)
    .update(`${identifier}:${code}`)
    .digest("hex")
}

export function encodeStoredCode(hash: string, attempts: number) {
  return `${hash}:${attempts}`
}

export function decodeStoredCode(value: string) {
  const separator = value.lastIndexOf(":")
  if (separator === -1) return { hash: value, attempts: 0 }

  const attempts = Number.parseInt(value.slice(separator + 1), 10)
  return {
    hash: value.slice(0, separator),
    attempts: Number.isNaN(attempts) ? CONFIRMATION_MAX_ATTEMPTS : attempts,
  }
}

export type CodeVerdict = "ok" | "wrong" | "expired" | "exhausted"

/**
 * Decides one attempt against a stored code. The caller persists the outcome:
 * delete on "ok"/"expired", store `attempts + 1` on "wrong", and keep the
 * row on "exhausted" (see `shouldDeleteAfter`).
 */
export function judgeConfirmationCode({
  stored,
  expiresAt,
  now,
  provided,
  secret,
  identifier,
}: {
  stored: string
  expiresAt: Date
  now: Date
  provided: string
  secret: string
  identifier: string
}): CodeVerdict {
  if (expiresAt.getTime() <= now.getTime()) return "expired"

  const { hash, attempts } = decodeStoredCode(stored)
  if (attempts >= CONFIRMATION_MAX_ATTEMPTS) return "exhausted"

  const expected = Buffer.from(hash, "hex")
  const actual = Buffer.from(
    hashConfirmationCode(secret, identifier, provided),
    "hex"
  )
  const matches =
    expected.length === actual.length && timingSafeEqual(expected, actual)

  return matches ? "ok" : "wrong"
}

/** Seconds until another code may be sent; 0 when sending is allowed. */
export function cooldownRemainingSeconds(createdAt: Date, now: Date) {
  const elapsed = (now.getTime() - createdAt.getTime()) / 1000
  return Math.max(0, Math.ceil(CONFIRMATION_COOLDOWN_SECONDS - elapsed))
}

function secondsUntil(target: Date, now: Date) {
  return Math.max(0, Math.ceil((target.getTime() - now.getTime()) / 1000))
}

export type IssuanceBlock = {
  code: "COOLDOWN" | "CODE_LIMIT"
  retryAfter: number
}

/**
 * Whether a new code may be issued, from what is on record. The three limits
 * are independent, so deleting or recreating the code row never resets them:
 * - a live code whose attempts are used up blocks reissuing until it expires
 *   (otherwise five fresh guesses would be one minute away, forever);
 * - one code per cooldown window, judged by the latest issuance on record;
 * - at most CONFIRMATION_MAX_ISSUES codes per hour.
 */
export function issuanceBlock({
  now,
  stored,
  issuedAt,
}: {
  now: Date
  /** The code row, if one exists. */
  stored?: { value: string; createdAt: Date; expiresAt: Date }
  /** Every issuance inside the cap window, whatever happened to its row. */
  issuedAt: readonly Date[]
}): IssuanceBlock | null {
  if (stored && stored.expiresAt.getTime() > now.getTime()) {
    if (decodeStoredCode(stored.value).attempts >= CONFIRMATION_MAX_ATTEMPTS) {
      return {
        code: "COOLDOWN",
        retryAfter: Math.max(1, secondsUntil(stored.expiresAt, now)),
      }
    }
  }

  const latest = Math.max(
    stored?.createdAt.getTime() ?? 0,
    ...issuedAt.map((date) => date.getTime())
  )
  if (latest > 0) {
    const retryAfter = cooldownRemainingSeconds(new Date(latest), now)
    if (retryAfter > 0) return { code: "COOLDOWN", retryAfter }
  }

  const windowStart = now.getTime() - CONFIRMATION_ISSUE_WINDOW_SECONDS * 1000
  const inWindow = issuedAt
    .map((date) => date.getTime())
    .filter((time) => time > windowStart)
    .toSorted((a, b) => a - b)
  if (inWindow.length >= CONFIRMATION_MAX_ISSUES) {
    // The window frees a slot when the oldest one that still counts ages out.
    const blocking = inWindow[inWindow.length - CONFIRMATION_MAX_ISSUES] ?? 0
    return {
      code: "CODE_LIMIT",
      retryAfter: Math.max(
        1,
        secondsUntil(
          new Date(blocking + CONFIRMATION_ISSUE_WINDOW_SECONDS * 1000),
          now
        )
      ),
    }
  }

  return null
}

/** What happens to the stored row after an attempt. */
export function shouldDeleteAfter(verdict: CodeVerdict) {
  // An exhausted code stays until it expires: deleting it would let the next
  // request mint a fresh one with five new attempts.
  return verdict === "ok" || verdict === "expired"
}
