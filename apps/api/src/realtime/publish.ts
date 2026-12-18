import { sql } from "drizzle-orm"

import { getDb } from "../db"
import { REALTIME_CHANNEL } from "./constants"
import {
  encodeNotification,
  MAX_TARGETS,
  ORIGIN_HEADER,
  parseOrigin,
  type Notification,
  type UserTopic,
  type WorkspaceTopic,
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
export async function publishAll(notifications: readonly Notification[]) {
  if (notifications.length === 0) return
  try {
    // One statement for the whole fan-out: one connection, one round trip.
    await getDb().execute(
      sql`select pg_notify(${REALTIME_CHANNEL}, payload) from unnest(${sql.param(
        notifications.map(encodeNotification)
      )}::text[]) as payload`
    )
  } catch (error) {
    console.error(
      "[realtime] notify failed:",
      error instanceof Error ? error.name : "unknown"
    )
  }
}

function notify(notification: Notification) {
  return publishAll([notification])
}

type ChangeInput = {
  workspaceId: string
  topics: WorkspaceTopic[]
  origin?: string | undefined
  actorId?: string | undefined
  /** Deliver to this person's streams only. */
  userId?: string | undefined
  /** Ids of the records touched; dropped when empty or over MAX_TARGETS. */
  targets?: readonly string[] | undefined
  /** The projects the change is about (see `projects` in the message). */
  projectIds?: readonly string[] | undefined
}

/** The notification `publishChange` sends, for callers batching several. */
export function changeNotification(input: ChangeInput): Notification {
  const { workspaceId, topics, origin, actorId, userId, targets } = input
  const ids = targets ? [...new Set(targets)] : []
  const projects = input.projectIds ? [...new Set(input.projectIds)] : []
  return {
    kind: "change",
    workspaceId,
    topics,
    ...(origin ? { origin } : {}),
    ...(actorId ? { actorId } : {}),
    ...(userId ? { userId } : {}),
    ...(ids.length > 0 && ids.length <= MAX_TARGETS ? { targets: ids } : {}),
    // Writers name the one or few projects they touched, never over the cap.
    ...(projects.length > 0 ? { projects } : {}),
  }
}

export function publishChange(input: ChangeInput) {
  return publishAll([changeNotification(input)])
}

/** A change only these people's user rooms hear (their own lists and account). */
export function publishUserChange(input: {
  userIds: readonly string[]
  topics: UserTopic[]
  origin?: string | undefined
  actorId?: string | undefined
}) {
  return publishAll(userChangeNotifications(input))
}

/** One `user` notification per distinct person. */
export function userChangeNotifications(input: {
  userIds: readonly string[]
  topics: UserTopic[]
  origin?: string | undefined
  actorId?: string | undefined
}): Notification[] {
  const { topics, origin, actorId } = input
  const who = {
    ...(origin ? { origin } : {}),
    ...(actorId ? { actorId } : {}),
  }
  return [...new Set(input.userIds)].map((userId) =>
    Object.assign({ kind: "user" as const, userId, topics }, who)
  )
}

/** Closes the person's streams in the workspace (everyone's without `userId`). */
export function publishRevoke(input: { workspaceId: string; userId?: string }) {
  return notify({ kind: "revoke", ...input })
}

/** Closes every stream of the person, whatever workspace it looks at. */
export function publishRevokeUser(input: { userId: string }) {
  return notify({ kind: "revoke-user", userId: input.userId })
}

/**
 * Tells the platform admins' activity streams that something they count
 * happened (a new account, a sign-in, a workspace): no workspace hears it.
 */
export function publishActivity() {
  return notify({ kind: "activity" })
}

/** What a request exposes here: its header and the signed-in caller. */
type RequestLike = {
  req: { header: (name: string) => string | undefined }
  var: { user: { id: string } }
}

/** The tab id the caller's request carries, and who the caller is. */
function originOf(c: RequestLike) {
  return {
    origin: parseOrigin(c.req.header(ORIGIN_HEADER)),
    actorId: c.var.user.id,
  }
}

/**
 * `publishChange` for the caller's workspace, echoing their tab's origin to
 * their own streams. `targets` names the records touched, so clients refetch
 * only those (see `targets`). `audience: "actor"` keeps it to the caller's
 * streams; `{ userId }` to that person's streams; the default is the
 * workspace.
 */
export function publishFromRequest(
  c: RequestLike,
  workspaceId: string,
  topics: WorkspaceTopic[],
  audience: "workspace" | "actor" | { userId: string } = "workspace",
  /** The records touched, so clients refetch only those (see `targets`). */
  targets?: readonly string[],
  /** The projects the change is about: streams limited to others skip it. */
  projectIds?: readonly string[]
) {
  const { origin, actorId } = originOf(c)
  return publishChange({
    workspaceId,
    topics,
    origin,
    actorId,
    targets,
    projectIds,
    userId:
      audience === "actor"
        ? actorId
        : typeof audience === "object"
          ? audience.userId
          : undefined,
  })
}

/**
 * `publishUserChange` for a request: the caller's own streams skip the
 * refetch their tab already did (the origin), everyone else's do not.
 */
export function publishUsersFromRequest(
  c: RequestLike,
  userIds: readonly string[],
  topics: UserTopic[]
) {
  return publishUserChange({ userIds, topics, ...originOf(c) })
}
