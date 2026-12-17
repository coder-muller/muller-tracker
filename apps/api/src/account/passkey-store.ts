import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server"
import { and, desc, eq, gt } from "drizzle-orm"

import { getDb } from "../db"
import { passkeys, verifications } from "../db/schema"
import { getEnv } from "../env"
import { ApiError } from "../http/errors"
import { lockBucket, recordSends, sendTimes } from "../send-events"
import type { ConfirmationAction } from "./confirmation-code"
import { consumeConfirmationCode } from "./confirmation-store"
import {
  challengeRateBlock,
  judgePasskeyChallenge,
  parseTransports,
  PASSKEY_CHALLENGE_TTL_SECONDS,
  PASSKEY_CHALLENGE_WINDOW_SECONDS,
  PASSKEY_GRANT_TTL_SECONDS,
  PASSKEY_PROMPT_TIMEOUT_MS,
  passkeyChallengeBucket,
  passkeyChallengeIdentifier,
  passkeyGrantIdentifier,
  relyingParty,
  type Proof,
} from "./passkey-confirmation"

/**
 * Asks the user's passkeys to sign a fresh challenge. The challenge is bound
 * to the user and the action, replaces any earlier one and dies after one
 * use, so a stolen assertion cannot confirm a different action or be replayed.
 */
export async function issuePasskeyChallenge({
  userId,
  action,
}: {
  userId: string
  action: ConfirmationAction
}) {
  const db = getDb()
  const owned = await db
    .select({
      credentialID: passkeys.credentialID,
      transports: passkeys.transports,
    })
    .from(passkeys)
    .where(eq(passkeys.userId, userId))
  if (owned.length === 0) {
    throw new ApiError(404, "NO_PASSKEY", "This account has no passkey")
  }

  const options = await generateAuthenticationOptions({
    rpID: relyingParty(getEnv().BETTER_AUTH_URL).rpID,
    allowCredentials: owned.map((row) => ({
      id: row.credentialID,
      transports: parseTransports(row.transports),
    })),
    userVerification: "required",
    timeout: PASSKEY_PROMPT_TIMEOUT_MS,
  })

  const identifier = passkeyChallengeIdentifier(action, userId)
  const bucket = passkeyChallengeBucket(userId)
  const now = new Date()

  await db.transaction(async (tx) => {
    // Serializes concurrent requests of one user, so a burst cannot all pass
    // the cap check.
    await lockBucket(tx, bucket)
    const retryAfter = challengeRateBlock({
      requestedAt: await sendTimes(
        tx,
        bucket,
        new Date(now.getTime() - PASSKEY_CHALLENGE_WINDOW_SECONDS * 1000)
      ),
      now,
    })
    if (retryAfter !== null) {
      throw new ApiError(
        429,
        "RATE_LIMITED",
        "Too many passkey prompts; try again shortly",
        { retryAfter }
      )
    }

    await tx
      .delete(verifications)
      .where(eq(verifications.identifier, identifier))
    await tx.insert(verifications).values({
      id: crypto.randomUUID(),
      identifier,
      value: options.challenge,
      expiresAt: new Date(now.getTime() + PASSKEY_CHALLENGE_TTL_SECONDS * 1000),
      createdAt: now,
      updatedAt: now,
    })
    await recordSends(tx, bucket, now)
  })

  return options
}

/**
 * Checks a passkey assertion for one action and consumes its challenge. The
 * challenge row is deleted before anything is verified and that delete is
 * committed whatever the outcome (the transaction never throws), so a failed
 * attempt cannot be retried against the same challenge. Every failure
 * answers the same INVALID_PASSKEY.
 */
async function consumePasskeyConfirmation({
  userId,
  action,
  response,
}: {
  userId: string
  action: ConfirmationAction
  response: AuthenticationResponseJSON
}) {
  const identifier = passkeyChallengeIdentifier(action, userId)
  const { rpID, origin } = relyingParty(getEnv().BETTER_AUTH_URL)

  const verified = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(verifications)
      .where(eq(verifications.identifier, identifier))
      .orderBy(desc(verifications.createdAt))
      .limit(1)
      .for("update")
    if (!row) return false

    await tx.delete(verifications).where(eq(verifications.id, row.id))
    if (
      judgePasskeyChallenge({ expiresAt: row.expiresAt, now: new Date() }) !==
      "ok"
    ) {
      return false
    }

    // Everything below is contained, so the challenge delete above always
    // commits even when the lookup or the verification fails.
    try {
      // Scoped to the user: another person's credential never confirms this.
      const [passkey] = await tx
        .select()
        .from(passkeys)
        .where(
          and(
            eq(passkeys.credentialID, response.id),
            eq(passkeys.userId, userId)
          )
        )
        .limit(1)
        .for("update")
      if (!passkey) return false

      const result = await verifyAuthenticationResponse({
        response,
        expectedChallenge: row.value,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: passkey.credentialID,
          // Stored as base64 by the passkey plugin.
          publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64")),
          counter: passkey.counter,
          transports: parseTransports(passkey.transports),
        },
        requireUserVerification: true,
      })
      if (!result.verified) return false

      await tx
        .update(passkeys)
        .set({ counter: result.authenticationInfo.newCounter })
        .where(eq(passkeys.id, passkey.id))
      return true
    } catch {
      return false
    }
  })

  if (!verified) {
    throw new ApiError(
      400,
      "INVALID_PASSKEY",
      "The passkey could not be verified"
    )
  }
}

/** Spends whichever proof the request carries: the emailed code or a passkey. */
export async function consumeConfirmation({
  userId,
  action,
  proof,
}: {
  userId: string
  action: ConfirmationAction
  proof: Proof
}) {
  if ("passkey" in proof) {
    await consumePasskeyConfirmation({
      userId,
      action,
      response: proof.passkey,
    })
    return
  }
  await consumeConfirmationCode({ userId, action, code: proof.code })
}

/**
 * Lets one session register a passkey for a few minutes. The grant is the
 * result of confirming "add-passkey", and it is what the better-auth hooks
 * check before the plugin's own registration routes run.
 */
export async function createPasskeyGrant(sessionId: string) {
  const identifier = passkeyGrantIdentifier(sessionId)
  const now = new Date()
  await getDb().transaction(async (tx) => {
    await tx
      .delete(verifications)
      .where(eq(verifications.identifier, identifier))
    await tx.insert(verifications).values({
      id: crypto.randomUUID(),
      identifier,
      value: "granted",
      expiresAt: new Date(now.getTime() + PASSKEY_GRANT_TTL_SECONDS * 1000),
      createdAt: now,
      updatedAt: now,
    })
  })
  return { expiresInSeconds: PASSKEY_GRANT_TTL_SECONDS }
}

export async function hasPasskeyGrant(sessionId: string) {
  const [row] = await getDb()
    .select({ id: verifications.id })
    .from(verifications)
    .where(
      and(
        eq(verifications.identifier, passkeyGrantIdentifier(sessionId)),
        gt(verifications.expiresAt, new Date())
      )
    )
    .limit(1)
  return row !== undefined
}

export async function deletePasskeyGrant(sessionId: string) {
  await getDb()
    .delete(verifications)
    .where(eq(verifications.identifier, passkeyGrantIdentifier(sessionId)))
}
