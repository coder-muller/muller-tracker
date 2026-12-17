import { desc, eq } from "drizzle-orm"

import { getDb } from "../db"
import { verifications } from "../db/schema"
import { getEnv } from "../env"
import { sendConfirmationEmail } from "../email/send-confirmation-email"
import { ApiError } from "../http/errors"
import { lockBucket, recordSends, refundSends, sendTimes } from "../send-events"
import {
  CONFIRMATION_CODE_TTL_MINUTES,
  CONFIRMATION_COOLDOWN_SECONDS,
  CONFIRMATION_ISSUE_WINDOW_SECONDS,
  confirmationIdentifier,
  decodeStoredCode,
  encodeStoredCode,
  generateConfirmationCode,
  hashConfirmationCode,
  issuanceBlock,
  judgeConfirmationCode,
  shouldDeleteAfter,
  type ConfirmationAction,
} from "./confirmation-code"

/** Where the issuances of one user and action are counted. */
export function confirmationBucket(action: ConfirmationAction, userId: string) {
  return `confirm:${action}:${userId}`
}

/**
 * Creates and emails a code. The cooldown, the hourly cap and an exhausted
 * code's lock are all judged from records that deleting or recreating the
 * code row cannot reset (see `issuanceBlock`), so the endpoint can neither
 * flood an inbox nor hand out fresh guesses.
 */
export async function issueConfirmationCode({
  userId,
  email,
  action,
}: {
  userId: string
  email: string
  action: ConfirmationAction
}) {
  const identifier = confirmationIdentifier(action, userId)
  const bucket = confirmationBucket(action, userId)
  const code = generateConfirmationCode()
  const now = new Date()

  const [eventId] = await getDb().transaction(async (tx) => {
    // Serializes concurrent requests for the same user and action, so two
    // clicks cannot both pass the checks.
    await lockBucket(tx, bucket)

    const [latest] = await tx
      .select()
      .from(verifications)
      .where(eq(verifications.identifier, identifier))
      .orderBy(desc(verifications.createdAt))
      .limit(1)

    const issuedAt = await sendTimes(
      tx,
      bucket,
      new Date(now.getTime() - CONFIRMATION_ISSUE_WINDOW_SECONDS * 1000)
    )
    const blocked = issuanceBlock({ now, stored: latest, issuedAt })
    if (blocked) {
      throw new ApiError(
        429,
        blocked.code,
        blocked.code === "CODE_LIMIT"
          ? "Too many codes requested; try again later"
          : "Wait before asking for another code",
        { retryAfter: blocked.retryAfter }
      )
    }

    await tx
      .delete(verifications)
      .where(eq(verifications.identifier, identifier))
    await tx.insert(verifications).values({
      id: crypto.randomUUID(),
      identifier,
      value: encodeStoredCode(
        hashConfirmationCode(getEnv().BETTER_AUTH_SECRET, identifier, code),
        0
      ),
      expiresAt: new Date(
        now.getTime() + CONFIRMATION_CODE_TTL_MINUTES * 60_000
      ),
      createdAt: now,
      updatedAt: now,
    })
    return recordSends(tx, bucket, now)
  })

  try {
    await sendConfirmationEmail({ email, code, action })
  } catch (error) {
    // Nothing reached the inbox, so neither the cooldown nor the cap may
    // count it.
    const db = getDb()
    await db
      .delete(verifications)
      .where(eq(verifications.identifier, identifier))
    await refundSends(db, eventId ? [eventId] : [])
    throw error
  }

  return { cooldownSeconds: CONFIRMATION_COOLDOWN_SECONDS }
}

/**
 * Checks a code and consumes it (single use). A wrong guess costs one of the
 * five attempts; an expired code is deleted; an exhausted one stays until it
 * expires so it cannot be replaced by a fresh one. Every failure answers the
 * same INVALID_CODE.
 */
export async function consumeConfirmationCode({
  userId,
  action,
  code,
}: {
  userId: string
  action: ConfirmationAction
  code: string
}) {
  const identifier = confirmationIdentifier(action, userId)
  const secret = getEnv().BETTER_AUTH_SECRET

  const verdict = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(verifications)
      .where(eq(verifications.identifier, identifier))
      .orderBy(desc(verifications.createdAt))
      .limit(1)
      .for("update")

    if (!row) return "missing" as const

    const result = judgeConfirmationCode({
      stored: row.value,
      expiresAt: row.expiresAt,
      now: new Date(),
      provided: code,
      secret,
      identifier,
    })

    if (result === "wrong") {
      const { hash, attempts } = decodeStoredCode(row.value)
      await tx
        .update(verifications)
        .set({ value: encodeStoredCode(hash, attempts + 1) })
        .where(eq(verifications.id, row.id))
    } else if (shouldDeleteAfter(result)) {
      await tx.delete(verifications).where(eq(verifications.id, row.id))
    }
    return result
  })

  if (verdict !== "ok") {
    throw new ApiError(400, "INVALID_CODE", "The code is invalid or expired")
  }
}
