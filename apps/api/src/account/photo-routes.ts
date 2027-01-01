import { eq } from "drizzle-orm"
import { Hono } from "hono"

import { getDb } from "../db"
import { users } from "../db/schema"
import { ApiError } from "../http/errors"
import type { SessionEnv } from "../http/session"
import { jsonBody } from "../http/validate"
import { finalizeBody, uploadUrlBody } from "../images/schema"
import {
  createUploadUrl,
  finalizeUpload,
  replaceValue,
  type ImageStore,
} from "../images/service"

/** The signed-in user's own photo; locked so two changes cannot interleave. */
function photoStore(userId: string): ImageStore {
  return {
    slot: "avatar",
    ownerId: userId,
    write: (value, settle) =>
      getDb().transaction(async (tx) => {
        const [current] = await tx
          .select({ image: users.image })
          .from(users)
          .where(eq(users.id, userId))
          .for("update")
        if (!current) throw new ApiError(404, "NOT_FOUND", "User not found")
        await tx.update(users).set({ image: value }).where(eq(users.id, userId))
        return settle(tx, current.image)
      }),
  }
}

/**
 * Profile photo: the browser PUTs the file to Müller Upload with the signed
 * URL, then finalizes it. Mounted under /api/account (a session is already required).
 */
export const photoRoutes = new Hono<SessionEnv>()
  .post("/uploads", jsonBody(uploadUrlBody), async (c) => {
    const { contentType, size } = c.req.valid("json")
    const userId = c.var.user.id
    return c.json(
      await createUploadUrl({
        userId,
        slot: "avatar",
        ownerId: userId,
        contentType,
        size,
      })
    )
  })

  .put("/", jsonBody(finalizeBody), async (c) => {
    const { key } = c.req.valid("json")
    return c.json(await finalizeUpload(photoStore(c.var.user.id), key))
  })

  .delete("/", async (c) => {
    const { previousKey } = await replaceValue(photoStore(c.var.user.id), null)
    return c.json({ image: null, previousKey })
  })
