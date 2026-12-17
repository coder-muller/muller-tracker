import { APIError, getSessionFromCtx } from "better-auth/api"
import { eq } from "drizzle-orm"

import { getDb } from "../db"
import { invitations } from "../db/schema"
import {
  memberUserIds,
  pendingInviteeIds,
  workspaceIdsOf,
} from "../realtime/audience"
import {
  ORIGIN_HEADER,
  parseOrigin,
  type Notification,
  type UserTopic,
} from "../realtime/message"
import {
  changeNotification,
  publishAll,
  userChangeNotifications,
} from "../realtime/publish"
import { ACCEPT_INVITATION_PATH } from "./keep-active-workspace"
import { CHANGE_EMAIL_PATH } from "./email-change"
import {
  PASSKEY_UPDATE_PATH,
  PASSKEY_VERIFY_REGISTRATION_PATH,
} from "./passkey-hooks"

type HookContext = Parameters<typeof getSessionFromCtx>[0]
type AfterContext = HookContext & { context: { returned?: unknown } }

const CREATE_WORKSPACE_PATH = "/organization/create"
const UPDATE_WORKSPACE_PATH = "/organization/update"
const SET_ACTIVE_PATH = "/organization/set-active"
const REJECT_INVITATION_PATH = "/organization/reject-invitation"
const UPDATE_USER_PATH = "/update-user"

/** Routes that only touch the person's sessions or passkeys. */
const SECURITY_PATHS = new Set([
  "/change-password",
  "/revoke-session",
  "/revoke-other-sessions",
  PASSKEY_VERIFY_REGISTRATION_PATH,
  PASSKEY_UPDATE_PATH,
  "/passkey/delete-passkey",
])

/** A string field of a request body, if it carries one. */
function field(body: unknown, name: string) {
  const value =
    body && typeof body === "object" && name in body
      ? Reflect.get(body, name)
      : undefined
  return typeof value === "string" ? value : null
}

/** The invitation's workspace, read from the row (it stays after accept/reject). */
async function workspaceOfInvitation(body: unknown) {
  const invitationId = field(body, "invitationId")
  if (!invitationId) return null

  const [row] = await getDb()
    .select({ workspaceId: invitations.organizationId })
    .from(invitations)
    .where(eq(invitations.id, invitationId))
    .limit(1)
  return row?.workspaceId ?? null
}

/**
 * Everything better-auth changes that a screen shows: creating, renaming or
 * switching workspaces, accepting or rejecting an invitation, and the
 * person's own name, address, password, sessions and passkeys. Announced
 * here, once the route has succeeded, because these never pass through our
 * own routes. This hook is the only place that sees the request, so the
 * tab's origin is echoed to the person's own streams like everywhere else.
 *
 * Best-effort, like every publish: a failure is only logged. Never rejects,
 * so the hook runs it without waiting: the response does not depend on it.
 */
export async function announceAuthChange(ctx: AfterContext) {
  try {
    if (ctx.context.returned instanceof APIError) return

    const path = ctx.path
    const isUserPath =
      path === CREATE_WORKSPACE_PATH ||
      path === UPDATE_WORKSPACE_PATH ||
      path === SET_ACTIVE_PATH ||
      path === ACCEPT_INVITATION_PATH ||
      path === REJECT_INVITATION_PATH ||
      path === UPDATE_USER_PATH ||
      path === CHANGE_EMAIL_PATH ||
      SECURITY_PATHS.has(path)
    if (!isUserPath) return

    const current = ctx.context.session ?? (await getSessionFromCtx(ctx))
    const userId = current?.user.id
    if (!userId) return

    const origin = parseOrigin(ctx.request?.headers.get(ORIGIN_HEADER))
    // Everything this request announces goes out in one statement.
    const notifications: Notification[] = []
    const tell = (userIds: readonly string[], topics: UserTopic[]) =>
      notifications.push(
        ...userChangeNotifications({
          userIds,
          topics,
          origin,
          actorId: userId,
        })
      )
    const mine = (topics: UserTopic[]) => tell([userId], topics)

    if (path === CREATE_WORKSPACE_PATH) {
      // The new workspace is active for the session that made it.
      mine(["workspaces", "session"])
    } else if (path === UPDATE_WORKSPACE_PATH) {
      // Its name or logo, for the members looking at it and in everyone's
      // switcher. The body names the workspace; else it is the active one.
      const workspaceId =
        field(ctx.body, "organizationId") ??
        current.session.activeOrganizationId
      if (typeof workspaceId === "string" && workspaceId) {
        notifications.push(
          changeNotification({
            workspaceId,
            topics: ["workspace", "audit"],
            origin,
            actorId: userId,
          })
        )
        tell(await memberUserIds(workspaceId), ["workspaces"])
      }
    } else if (path === SET_ACTIVE_PATH) {
      mine(["session"])
    } else if (path === ACCEPT_INVITATION_PATH) {
      const workspaceId = await workspaceOfInvitation(ctx.body)
      // The inviter's pending list and the new member in everyone's.
      if (workspaceId) {
        notifications.push(
          changeNotification({
            workspaceId,
            topics: ["members", "invitations", "audit"],
          })
        )
      }
      mine(["workspaces", "invitations", "session"])
    } else if (path === REJECT_INVITATION_PATH) {
      const workspaceId = await workspaceOfInvitation(ctx.body)
      if (workspaceId) {
        notifications.push(
          changeNotification({ workspaceId, topics: ["invitations", "audit"] })
        )
      }
      mine(["invitations"])
    } else if (SECURITY_PATHS.has(path)) {
      mine(["security"])
    } else {
      // A new name or address shows in every workspace I am in (the members
      // lists, the "invited by" of my invitations) and, for the address, in
      // which invitations reach my inbox.
      const [workspaceIds, invitees] = await Promise.all([
        workspaceIdsOf(userId),
        pendingInviteeIds({ inviterId: userId }),
      ])
      mine(
        path === CHANGE_EMAIL_PATH ? ["account", "invitations"] : ["account"]
      )
      for (const workspaceId of workspaceIds) {
        notifications.push(
          changeNotification({
            workspaceId,
            // The log names people as they are called now.
            topics: ["members", "invitations", "audit"],
            origin,
            actorId: userId,
          })
        )
      }
      notifications.push(
        ...userChangeNotifications({
          userIds: invitees,
          topics: ["invitations"],
        })
      )
    }
    await publishAll(notifications)
  } catch (error) {
    console.error(
      "[realtime] could not announce an auth change:",
      error instanceof Error ? error.name : "unknown"
    )
  }
}
