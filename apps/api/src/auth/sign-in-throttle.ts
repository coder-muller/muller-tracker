import { APIError } from "better-auth/api"

import { getDb } from "../db"
import { recordSends, sendTimes } from "../send-events"

export const SIGN_IN_PATH = "/sign-in/email"

/** Wrong passwords one address absorbs per window, from any number of IPs. */
export const MAX_SIGN_IN_FAILURES = 10
export const SIGN_IN_FAILURE_WINDOW_MS = 15 * 60 * 1000
const EMAIL_MAX_LENGTH = 320

/** Same text as better-auth's own rate limiter, so the two look alike. */
const RATE_LIMIT_MESSAGE = "Too many requests. Please try again later."

/**
 * What the throttle reads and writes, so the rule is testable without a
 * database. Failures live in `send_events`, next to the code email caps.
 */
export type FailureStore = {
  failuresSince(bucket: string, since: Date): Promise<Date[]>
  record(bucket: string, now: Date): Promise<void>
}

const databaseStore: FailureStore = {
  failuresSince: (bucket, since) => sendTimes(getDb(), bucket, since),
  record: async (bucket, now) => {
    await recordSends(getDb(), bucket, now)
  },
}

/** One bucket per normalized address, whether or not the account exists. */
export function signInFailureBucket(email: string) {
  return `signin-fail:${email.trim().toLowerCase().slice(0, EMAIL_MAX_LENGTH)}`
}

/** Seconds until enough failures age out for one more attempt; 0 if not throttled. */
export function throttleRetryAfter(failures: Date[], now: Date) {
  if (failures.length < MAX_SIGN_IN_FAILURES) return 0
  const sorted = failures.map((at) => at.getTime()).toSorted((a, b) => a - b)
  const blocking = sorted[sorted.length - MAX_SIGN_IN_FAILURES]
  if (blocking === undefined) return 0
  const wait = blocking + SIGN_IN_FAILURE_WINDOW_MS - now.getTime()
  return Math.max(1, Math.ceil(wait / 1000))
}

/**
 * Rejects the attempt, before the password is looked at, once the address
 * has too many recent failures. Unknown addresses count too, so the answer
 * never says whether the account exists.
 */
export async function assertSignInAllowed(
  email: string,
  store: FailureStore = databaseStore,
  now = new Date()
) {
  const failures = await store.failuresSince(
    signInFailureBucket(email),
    new Date(now.getTime() - SIGN_IN_FAILURE_WINDOW_MS)
  )
  const retryAfter = throttleRetryAfter(failures, now)
  if (retryAfter === 0) return
  throw new APIError(
    "TOO_MANY_REQUESTS",
    { message: RATE_LIMIT_MESSAGE },
    { "X-Retry-After": String(retryAfter) }
  )
}

export async function recordSignInFailure(
  email: string,
  store: FailureStore = databaseStore,
  now = new Date()
) {
  await store.record(signInFailureBucket(email), now)
}

/** A wrong email or password, the one failure that counts (not an unverified email). */
export function isCredentialFailure(error: unknown) {
  if (!(error instanceof APIError)) return false
  const body: unknown = error.body
  return (
    typeof body === "object" &&
    body !== null &&
    "code" in body &&
    body.code === "INVALID_EMAIL_OR_PASSWORD"
  )
}
