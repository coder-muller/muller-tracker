import type {
  AuthenticationResponseJSON,
  AuthenticatorTransportFuture,
} from "@simplewebauthn/server"
import { z } from "zod"

import { CONFIRMATION_CODE_LENGTH } from "../workspaces/shared"
import type { ConfirmationAction } from "./confirmation-code"

/**
 * Pure rules of the passkey proof that stands in for the emailed code on
 * destructive actions, and of the grant that lets a session add a passkey.
 * Storage lives in `passkey-store.ts`.
 */

/** How long an assertion challenge, or an add-passkey grant, stays valid. */
export const PASSKEY_CHALLENGE_TTL_SECONDS = 5 * 60
export const PASSKEY_GRANT_TTL_SECONDS = 5 * 60
/** How long the browser prompt may stay open (WebAuthn `timeout`). */
export const PASSKEY_PROMPT_TIMEOUT_MS = 60_000

/** Challenges one user can ask for per window, whatever the action. */
const CHALLENGES_PER_WINDOW = 10
export const PASSKEY_CHALLENGE_WINDOW_SECONDS = 60

/** One live challenge per user and action, kept in `verifications`. */
export function passkeyChallengeIdentifier(
  action: ConfirmationAction,
  userId: string
) {
  return `passkey-confirm:${action}:${userId}`
}

/** One grant per session: it lets that session (only) register a passkey. */
export function passkeyGrantIdentifier(sessionId: string) {
  return `passkey-grant:${sessionId}`
}

/** Where the challenge requests of one user are counted. */
export function passkeyChallengeBucket(userId: string) {
  return `passkey-challenge:${userId}`
}

/**
 * The WebAuthn relying party follows the public URL: the id is its hostname
 * and the only origin an assertion may come from is its origin.
 */
export function relyingParty(baseUrl: string) {
  const url = new URL(baseUrl)
  return { rpID: url.hostname, origin: url.origin }
}

export type ChallengeVerdict = "ok" | "expired"

/** A challenge is good until its expiry; the caller deletes it either way. */
export function judgePasskeyChallenge({
  expiresAt,
  now,
}: {
  expiresAt: Date
  now: Date
}): ChallengeVerdict {
  return expiresAt.getTime() > now.getTime() ? "ok" : "expired"
}

/** Seconds to wait before another challenge, or null when one may be issued. */
export function challengeRateBlock({
  requestedAt,
  now,
}: {
  /** Requests inside the window, oldest first. */
  requestedAt: readonly Date[]
  now: Date
}): number | null {
  const windowMs = PASSKEY_CHALLENGE_WINDOW_SECONDS * 1000
  const live = requestedAt
    .map((date) => date.getTime())
    .filter((time) => time > now.getTime() - windowMs)
    .toSorted((a, b) => a - b)
  if (live.length < CHALLENGES_PER_WINDOW) return null

  const blocking = live[live.length - CHALLENGES_PER_WINDOW] ?? now.getTime()
  return Math.max(1, Math.ceil((blocking + windowMs - now.getTime()) / 1000))
}

const KNOWN_TRANSPORTS = [
  "ble",
  "cable",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
] as const satisfies readonly AuthenticatorTransportFuture[]

/** The plugin stores transports as a comma-separated string. */
export function parseTransports(
  stored: string | null | undefined
): AuthenticatorTransportFuture[] | undefined {
  if (!stored) return undefined
  const known: readonly string[] = KNOWN_TRANSPORTS
  const transports = stored
    .split(",")
    .filter((item) => known.includes(item))
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- filtered against the known list just above
    .map((item) => item as AuthenticatorTransportFuture)
  return transports.length > 0 ? transports : undefined
}

/** The assertion the browser returns, with sizes capped (it is user input). */
const BASE64URL_MAX = 4096
const passkeyAssertion = z.looseObject({
  id: z.string().min(1).max(1024),
  rawId: z.string().min(1).max(1024),
  type: z.literal("public-key"),
  response: z.looseObject({
    clientDataJSON: z.string().min(1).max(BASE64URL_MAX),
    authenticatorData: z.string().min(1).max(BASE64URL_MAX),
    signature: z.string().min(1).max(BASE64URL_MAX),
    userHandle: z.string().max(1024).optional(),
  }),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
})

const codeField = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${CONFIRMATION_CODE_LENGTH}}$`))

/** The two ways to prove the action; exactly one must be sent. */
const proofShape = {
  code: codeField.optional(),
  passkey: passkeyAssertion.optional(),
}

export type Proof = { code: string } | { passkey: AuthenticationResponseJSON }

type ProofFields = { code?: unknown; passkey?: unknown }

function hasExactlyOneProof({ code, passkey }: ProofFields) {
  return (code === undefined) !== (passkey === undefined)
}

/**
 * An object schema carrying `code` / `passkey`, refused unless exactly one is
 * there. `apiCode` makes `jsonBody` answer INVALID_PROOF instead of the
 * generic INVALID_INPUT.
 */
export function withProof<T extends z.ZodRawShape>(shape: T) {
  return z.object({ ...shape, ...proofShape }).refine(hasExactlyOneProof, {
    message: "Send either a code or a passkey, not both",
    params: { apiCode: "INVALID_PROOF" },
  })
}

/** Reads the proof out of a validated body. */
export function proofOf({
  code,
  passkey,
}: {
  code?: string | undefined
  passkey?: AuthenticationResponseJSON | undefined
}): Proof {
  if (code !== undefined && passkey === undefined) return { code }
  if (passkey !== undefined && code === undefined) return { passkey }
  throw new Error("Body without exactly one proof got past validation")
}
