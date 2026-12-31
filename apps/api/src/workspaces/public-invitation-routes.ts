import { eq } from "drizzle-orm"
import { Hono } from "hono"

import { auth } from "../auth/server"
import { getDb } from "../db"
import { invitations, workspaces, users } from "../db/schema"
import { linkObjects } from "../images/objects"
import { buildImageKey, parseImageUrl } from "../images/policy"
import { maskEmail } from "./invitations"
import {
  markOf,
  presetOrBasic,
  type AccessPresetKey,
  type WorkspaceMark,
} from "./shared"

type InvitationStatus =
  | "pending"
  | "expired"
  | "canceled"
  | "accepted"
  | "rejected"
  | "not_found"

type InvitationPreview = {
  status: InvitationStatus
  workspace?: { name: string; logo: string | null; mark: WorkspaceMark }
  inviterName?: string
  /** What the person gets on accepting. */
  preset?: AccessPresetKey
  emailHint?: string
  expiresAt?: Date
  /** null when signed out; otherwise whether the session email is the invitee. */
  forMe: boolean | null
}

/** The ids better-auth generates; anything else cannot exist. */
const INVITATION_ID = /^[A-Za-z0-9_-]{1,128}$/

/** Resolves what a stored status means right now. */
export function resolveStatus(status: string, expiresAt: Date, now: Date) {
  if (status === "accepted" || status === "rejected" || status === "canceled") {
    return status
  }
  return expiresAt.getTime() <= now.getTime() ? "expired" : "pending"
}

async function sessionEmail(headers: Headers) {
  try {
    const result = await auth.api.getSession({ headers })
    return result?.user.email.toLowerCase() ?? null
  } catch {
    return null
  }
}

/**
 * Public: the invitation page must render for someone who is signed out (and
 * may not have an account yet). It never says whether an account exists for
 * the invited address; the address is masked, and `forMe` is only computed
 * from the caller's own session.
 */
export const publicInvitationRoutes = new Hono().get("/:id", async (c) => {
  // The id is a bearer link; keep every answer out of shared caches.
  c.header("Cache-Control", "no-store")

  const id = c.req.param("id")
  const notFound: InvitationPreview = { status: "not_found", forMe: null }
  if (!INVITATION_ID.test(id)) return c.json(notFound)

  // The session lookup does not depend on the invitation: run them together.
  const [[row], email] = await Promise.all([
    getDb()
      .select({
        email: invitations.email,
        accessPreset: invitations.accessPreset,
        status: invitations.status,
        expiresAt: invitations.expiresAt,
        organizationId: invitations.organizationId,
        workspaceName: workspaces.name,
        workspaceLogo: workspaces.logo,
        workspaceMarkShape: workspaces.markShape,
        workspaceMarkPalette: workspaces.markPalette,
        inviterName: users.name,
      })
      .from(invitations)
      .innerJoin(workspaces, eq(workspaces.id, invitations.organizationId))
      .innerJoin(users, eq(users.id, invitations.inviterId))
      .where(eq(invitations.id, id))
      .limit(1),
    sessionEmail(c.req.raw.headers),
  ])

  if (!row) return c.json(notFound)

  const forMe = email === null ? null : email === row.email.toLowerCase()
  const status = resolveStatus(row.status, row.expiresAt, new Date())

  // A finished invitation only needs to say so.
  if (status !== "pending" && status !== "expired") {
    return c.json({ status, forMe } satisfies InvitationPreview)
  }

  // The visitor holds no session, so an uploaded logo is a signed URL (the
  // invitation id is the proof); legacy values stay as they are.
  const upload = parseImageUrl(row.workspaceLogo)
  const uploadKey = upload && buildImageKey(upload)
  const logo = uploadKey
    ? ((await linkObjects([uploadKey])).get(uploadKey) ?? null)
    : row.workspaceLogo

  const preview: InvitationPreview = {
    status,
    workspace: {
      name: row.workspaceName,
      logo,
      mark: markOf({
        markShape: row.workspaceMarkShape,
        markPalette: row.workspaceMarkPalette,
      }),
    },
    inviterName: row.inviterName,
    preset: presetOrBasic(row.accessPreset),
    emailHint: maskEmail(row.email),
    expiresAt: row.expiresAt,
    forMe,
  }
  return c.json(preview)
})
