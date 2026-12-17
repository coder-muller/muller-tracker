import { and, eq, gt, inArray, lt, sql } from "drizzle-orm"

import { sendEvents } from "./db/schema"
import type { Executor } from "./workspaces/db"

/** The longest window any cap uses; older rows are dead weight. */
const RETENTION_MS = 24 * 60 * 60 * 1000

/**
 * Serializes work on one bucket for the rest of the transaction, so two
 * requests cannot both read "under the cap" and both send.
 */
export async function lockBucket(tx: Executor, bucket: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${bucket}))`)
}

/** When emails of this bucket went out inside the window, oldest first. */
export async function sendTimes(
  executor: Executor,
  bucket: string,
  since: Date
): Promise<Date[]> {
  const rows = await executor
    .select({ createdAt: sendEvents.createdAt })
    .from(sendEvents)
    .where(and(eq(sendEvents.bucket, bucket), gt(sendEvents.createdAt, since)))
    .orderBy(sendEvents.createdAt)
  return rows.map((row) => row.createdAt)
}

/** Records `count` sends and returns their ids (to refund on failure). */
export async function recordSends(
  executor: Executor,
  bucket: string,
  now: Date,
  count = 1
): Promise<string[]> {
  if (count <= 0) return []
  const ids = Array.from({ length: count }, () => crypto.randomUUID())
  await executor
    .insert(sendEvents)
    .values(ids.map((id) => ({ id, bucket, createdAt: now })))
  // Housekeeping rides along with writes; no job needed.
  await executor
    .delete(sendEvents)
    .where(lt(sendEvents.createdAt, new Date(now.getTime() - RETENTION_MS)))
  return ids
}

/** Takes recorded sends back, for emails that never left. */
export async function refundSends(executor: Executor, ids: string[]) {
  if (ids.length === 0) return
  await executor.delete(sendEvents).where(inArray(sendEvents.id, ids))
}

/** Forgets whole buckets (a deleted user's, a deleted invitation's). */
export async function clearBuckets(executor: Executor, buckets: string[]) {
  if (buckets.length === 0) return
  await executor.delete(sendEvents).where(inArray(sendEvents.bucket, buckets))
}
