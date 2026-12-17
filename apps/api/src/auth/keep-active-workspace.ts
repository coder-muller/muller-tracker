import { getSessionFromCtx, APIError } from "better-auth/api"
import { eq } from "drizzle-orm"

import { getDb } from "../db"
import { sessions } from "../db/schema"

export const ACCEPT_INVITATION_PATH = "/organization/accept-invitation"

/** The active workspace a session had before accepting, keyed by its request. */
const before = new WeakMap<
  Request,
  { sessionId: string; workspaceId: string }
>()

type HookContext = Parameters<typeof getSessionFromCtx>[0]

/**
 * better-auth makes the accepted workspace active. The product keeps the user
 * where they are (unless they have no workspace yet), so the previous one is
 * remembered here and put back after the accept in `restoreActiveWorkspace`.
 */
export async function rememberActiveWorkspace(ctx: HookContext) {
  if (!ctx.request) return

  const current = await getSessionFromCtx(ctx)
  const workspaceId = current?.session.activeOrganizationId
  if (current && typeof workspaceId === "string" && workspaceId) {
    before.set(ctx.request, { sessionId: current.session.id, workspaceId })
  }
}

export async function restoreActiveWorkspace(
  ctx: HookContext & { context: { returned?: unknown } }
) {
  if (!ctx.request) return

  const previous = before.get(ctx.request)
  if (!previous) return
  before.delete(ctx.request)

  // A failed accept changed nothing.
  if (ctx.context.returned instanceof APIError) return

  await getDb()
    .update(sessions)
    .set({ activeOrganizationId: previous.workspaceId })
    .where(eq(sessions.id, previous.sessionId))
}
