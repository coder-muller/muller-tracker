import { sql } from "drizzle-orm"
import type { Context } from "hono"

import { getDb } from "../db"
import type { WorkspaceEnv } from "../workspaces/context"
import { REALTIME_CHANNEL } from "./constants"
import {
  encodeNotification,
  ORIGIN_HEADER,
  parseOrigin,
  type Notification,
  type RealtimeTopic,
} from "./message"

/**
 * NOTIFY goes out through the query pool AFTER the write has committed (the
 * routes call this once their transaction has returned), not inside it:
 * a rolled-back or failed write never announces anything, and a notified
 * process always refetches committed data. The trade-off is a crash between
 * commit and NOTIFY, which loses one signal; the polling fallback and the
 * 15-minute reconnect cover that.
 *
 * Best-effort: the mutation already succeeded, so a failure is only logged.
 * Never rejects, so callers may `void` it.
 */
async function notify(notification: Notification) {
  try {
    await getDb().execute(
      sql`select pg_notify(${REALTIME_CHANNEL}, ${encodeNotification(notification)})`
    )
  } catch (error) {
    console.error(
      "[realtime] notify failed:",
      error instanceof Error ? error.name : "unknown"
    )
  }
}

export function publishChange(input: {
  workspaceId: string
  topics: RealtimeTopic[]
  origin?: string | undefined
  actorId?: string | undefined
  /** Deliver to this person's streams only (private or personal changes). */
  userId?: string | undefined
}) {
  const { workspaceId, topics, origin, actorId, userId } = input
  return notify({
    kind: "change",
    workspaceId,
    topics,
    ...(origin ? { origin } : {}),
    ...(actorId ? { actorId } : {}),
    ...(userId ? { userId } : {}),
  })
}

/**
 * Tells the platform admins' activity streams that something they count
 * happened (a new account, a sign-in, a workspace): no workspace hears it.
 */
export function publishActivity() {
  return notify({ kind: "activity" })
}

/** Closes the person's streams in the workspace (everyone's without `userId`). */
export function publishRevoke(input: { workspaceId: string; userId?: string }) {
  return notify({ kind: "revoke", ...input })
}

/**
 * `publishChange` for the caller's active workspace, echoing their tab's origin
 * to their own streams. `audience: "actor"` keeps it to the caller's streams;
 * `{ userId }` keeps it to that person's streams (what changed is only their
 * own view); the default is the workspace.
 */
export function publishFromRequest(
  c: Context<WorkspaceEnv>,
  workspaceId: string,
  topics: RealtimeTopic[],
  audience: "workspace" | "actor" | { userId: string } = "workspace"
) {
  const actorId = c.var.user.id
  return publishChange({
    workspaceId,
    topics,
    origin: parseOrigin(c.req.header(ORIGIN_HEADER)),
    actorId,
    userId:
      audience === "actor"
        ? actorId
        : typeof audience === "object"
          ? audience.userId
          : undefined,
  })
}
