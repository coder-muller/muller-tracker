import { and, eq, gt, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { Hono } from "hono"

import { getDb } from "../db"
import { invitations, members, projects, workspaces, users } from "../db/schema"
import { ApiError } from "../http/errors"
import { requireSession, type SessionEnv } from "../http/session"
import { readObject } from "./objects"
import {
  buildImageKey,
  buildImageUrl,
  contentTypeForExtension,
  IMAGE_CACHE_CONTROL,
  parseImageKey,
  type ParsedImage,
} from "./policy"
import { storageFailed } from "./service"
import { IMAGE_PATH_PREFIX } from "./shared"

type Viewer = { id: string; email: string }

/** The owner, or anyone sharing a workspace with them. */
async function canViewAvatar(viewer: Viewer, ownerId: string) {
  if (viewer.id === ownerId) return true
  const ownerMembers = alias(members, "owner_members")
  const [shared] = await getDb()
    .select({ id: members.id })
    .from(members)
    .innerJoin(
      ownerMembers,
      eq(ownerMembers.organizationId, members.organizationId)
    )
    .where(and(eq(members.userId, viewer.id), eq(ownerMembers.userId, ownerId)))
    .limit(1)
  return Boolean(shared)
}

/** A member, or someone with a pending invitation (the inbox shows the logo). */
async function canViewLogo(viewer: Viewer, workspaceId: string) {
  const db = getDb()
  const [[member], [invitation]] = await Promise.all([
    db
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.organizationId, workspaceId),
          eq(members.userId, viewer.id)
        )
      )
      .limit(1),
    db
      .select({ id: invitations.id })
      .from(invitations)
      .where(
        and(
          eq(invitations.organizationId, workspaceId),
          sql`lower(${invitations.email}) = ${viewer.email.toLowerCase()}`,
          eq(invitations.status, "pending"),
          gt(invitations.expiresAt, new Date())
        )
      )
      .limit(1),
  ])
  return Boolean(member ?? invitation)
}

async function currentValue(image: ParsedImage) {
  const db = getDb()
  if (image.slot === "avatar") {
    const [row] = await db
      .select({ value: users.image })
      .from(users)
      .where(eq(users.id, image.ownerId))
      .limit(1)
    return row?.value ?? null
  }
  if (image.slot === "project") {
    // Project logos hold their own path; the object is current while a
    // project of this workspace still points at it.
    const path = buildImageUrl(image)
    const [row] = await db
      .select({ value: projects.logo })
      .from(projects)
      .where(
        and(eq(projects.organizationId, image.ownerId), eq(projects.logo, path))
      )
      .limit(1)
    return row?.value ?? null
  }
  if (image.slot === "task" || image.slot === "delivery") return null
  const [row] = await db
    .select({ value: workspaces.logo })
    .from(workspaces)
    .where(eq(workspaces.id, image.ownerId))
    .limit(1)
  return row?.value ?? null
}

/**
 * Stored images are private: the path in the row answers people allowed to see
 * it, and only while the row still points at it. With the bytes, not a link:
 * that is another each time, and the browser would download them again.
 */
export const imageRoutes = new Hono<SessionEnv>()
  .use(requireSession)
  .get("/*", async (c) => {
    const image = parseImageKey(c.req.path.slice(IMAGE_PATH_PREFIX.length))
    if (!image) throw new ApiError(404, "NOT_FOUND", "Not found")

    const viewer = c.var.user
    const [allowed, value] = await Promise.all([
      image.slot === "avatar"
        ? canViewAvatar(viewer, image.ownerId)
        : canViewLogo(viewer, image.ownerId),
      currentValue(image),
    ])
    if (!allowed) throw new ApiError(403, "FORBIDDEN", "Not allowed")
    // Only the object the row points to, never an older upload.
    if (value !== buildImageUrl(image)) {
      throw new ApiError(404, "NOT_FOUND", "Not found")
    }

    const bytes = await readObject(buildImageKey(image)).catch(storageFailed)
    if (!bytes) throw new ApiError(404, "NOT_FOUND", "Not found")
    return c.body(new Uint8Array(bytes), 200, {
      "Content-Type": contentTypeForExtension(image.extension),
      "Cache-Control": IMAGE_CACHE_CONTROL,
    })
  })
