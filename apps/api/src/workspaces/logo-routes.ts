import { eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import { actorOf, recordAudit, workspaceUpdateChanges } from "../audit/record"
import { getDb } from "../db"
import { workspaces } from "../db/schema"
import { ApiError } from "../http/errors"
import { jsonBody } from "../http/validate"
import { imageKey, uploadUrlBody } from "../images/schema"
import {
  createUploadUrl,
  finalizeUpload,
  replaceValue,
  type ImageStore,
} from "../images/service"
import { publishToMembers } from "../realtime/announce"
import { publishFromRequest } from "../realtime/publish"
import { requirePermission, type WorkspaceEnv } from "./context"

const logoBody = z.strictObject({
  source: z.literal("upload"),
  key: imageKey,
})

/** The logo shows in the workspace's data and in everyone's switcher. */
function announceLogo(
  c: Parameters<typeof publishFromRequest>[0],
  organizationId: string
) {
  void publishFromRequest(c, organizationId, ["workspace", "audit"])
  void publishToMembers(c, organizationId, ["workspaces"])
}

/**
 * The logo row is locked, so two changes cannot log the same "from"; the
 * audit entry holds stable paths, never signed URLs.
 */
function logoStore(
  organizationId: string,
  actor: ReturnType<typeof actorOf>
): ImageStore {
  return {
    slot: "logo",
    ownerId: organizationId,
    write: (value, settle) =>
      getDb().transaction(async (tx) => {
        const [current] = await tx
          .select({
            name: workspaces.name,
            logo: workspaces.logo,
            markShape: workspaces.markShape,
            markPalette: workspaces.markPalette,
          })
          .from(workspaces)
          .where(eq(workspaces.id, organizationId))
          .for("update")
        if (!current)
          throw new ApiError(404, "NOT_FOUND", "Workspace not found")

        await tx
          .update(workspaces)
          .set({ logo: value })
          .where(eq(workspaces.id, organizationId))
        const changes = workspaceUpdateChanges(current, { logo: value })
        if (changes.length > 0) {
          await recordAudit(tx, {
            organizationId,
            actor,
            action: "workspace.update",
            target: { id: organizationId, label: current.name },
            details: { changes },
          })
        }
        return settle(tx, current.logo)
      }),
  }
}

/**
 * The workspace's uploaded logo: signed PUT, then finalize; or none,
 * which shows the drawn mark. Needs the permission to edit the workspace.
 */
export const logoRoutes = new Hono<WorkspaceEnv>()
  .post("/uploads", jsonBody(uploadUrlBody), async (c) => {
    requirePermission(c.var.workspace, { organization: ["update"] })
    const { contentType, size } = c.req.valid("json")
    return c.json(
      await createUploadUrl({
        userId: c.var.user.id,
        slot: "logo",
        ownerId: c.var.workspace.organizationId,
        contentType,
        size,
      })
    )
  })

  .put("/", jsonBody(logoBody), async (c) => {
    requirePermission(c.var.workspace, { organization: ["update"] })
    const { organizationId } = c.var.workspace
    const { key } = c.req.valid("json")
    const store = logoStore(organizationId, actorOf(c))
    const { image, previousKey } = await finalizeUpload(store, key)
    announceLogo(c, organizationId)
    return c.json({ logo: image, previousKey })
  })

  .delete("/", async (c) => {
    requirePermission(c.var.workspace, { organization: ["update"] })
    const { organizationId } = c.var.workspace
    const { previousKey } = await replaceValue(
      logoStore(organizationId, actorOf(c)),
      null
    )
    announceLogo(c, organizationId)
    return c.json({ logo: null, previousKey })
  })
