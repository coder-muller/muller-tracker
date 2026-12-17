import { and, asc, eq, inArray } from "drizzle-orm"

import { members, sessions, users, verifications } from "../db/schema"
import { clearBuckets } from "../send-events"
import type { Executor } from "../workspaces/db"
import { OWNER_ROLE } from "../workspaces/shared"
import {
  CONFIRMATION_ACTIONS,
  confirmationIdentifier,
} from "./confirmation-code"
import { confirmationBucket } from "./confirmation-store"
import {
  passkeyChallengeBucket,
  passkeyChallengeIdentifier,
  passkeyGrantIdentifier,
} from "./passkey-confirmation"

/** Workspaces where the user is an owner; `lock` serializes against transfers. */
export async function ownedMemberships(
  executor: Executor,
  userId: string,
  { lock = false }: { lock?: boolean } = {}
) {
  const query = executor
    .select({
      memberId: members.id,
      organizationId: members.organizationId,
      role: members.role,
    })
    .from(members)
    .where(and(eq(members.userId, userId), eq(members.role, OWNER_ROLE)))
    .orderBy(asc(members.createdAt))

  return lock ? await query.for("update") : await query
}

/**
 * Deletes the user row and what better-auth cannot cascade: the confirmation
 * codes, passkey challenges and grants (keyed by text, not by a foreign key)
 * and the send buckets that rate-limit them. Sessions, accounts, passkeys and
 * memberships cascade. Run it last, inside the caller's transaction, once the
 * owned workspaces and the audit entries are dealt with.
 */
export async function purgeUser(tx: Executor, userId: string) {
  // Exact identifiers: a LIKE pattern would treat `%` and `_` in an id as
  // wildcards and could delete another user's codes. Grants are per
  // session, so the sessions are listed before they cascade away.
  const sessionRows = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.userId, userId))
  await tx
    .delete(verifications)
    .where(
      inArray(verifications.identifier, [
        ...CONFIRMATION_ACTIONS.flatMap((action) => [
          confirmationIdentifier(action, userId),
          passkeyChallengeIdentifier(action, userId),
        ]),
        ...sessionRows.map((row) => passkeyGrantIdentifier(row.id)),
      ])
    )
  await clearBuckets(tx, [
    ...CONFIRMATION_ACTIONS.map((action) => confirmationBucket(action, userId)),
    passkeyChallengeBucket(userId),
  ])
  await tx.delete(users).where(eq(users.id, userId))
}
