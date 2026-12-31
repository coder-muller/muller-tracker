import { and, inArray, lt, not, or, sql } from "drizzle-orm"

import { getDb } from "../db"
import { storedFiles } from "../db/schema"
import { TRASH_PREFIX, trashKey } from "./objects"
import { IMAGE_COLUMNS } from "./references"
import { uploads } from "./upload"

const EVERY_MS = 60 * 60 * 1000
/** With the hour between sweeps, the day a replaced image can be put back. */
const UNUSED_LASTS_MS = 23 * 60 * 60 * 1000

const isTrash = sql`starts_with(${storedFiles.key}, ${TRASH_PREFIX})`

/**
 * Deletes the files no record points at: abandoned uploads, replaced images,
 * and those of whatever was deleted. Never throws; what the service did not
 * delete stays in the trash for the next time.
 */
export async function sweepImages() {
  try {
    const db = getDb()
    const isUsed = or(
      ...IMAGE_COLUMNS.map(
        ({ value, before }) =>
          sql`exists (select from ${value.table} where ${value} = ${before}::text || ${storedFiles.key})`
      )
    )
    // The trash first, so nobody can save a file while it is being deleted.
    await db
      .update(storedFiles)
      .set({ key: trashKey })
      .where(
        and(
          lt(storedFiles.createdAt, new Date(Date.now() - UNUSED_LASTS_MS)),
          not(isTrash),
          sql`not (${isUsed})`
        )
      )

    const trash = await db.select().from(storedFiles).where(isTrash)
    if (trash.length === 0) return
    const fileIds = trash.map((row) => row.fileId)
    await uploads().deleteMany(fileIds, { timeout: "60s" })
    await db.delete(storedFiles).where(inArray(storedFiles.fileId, fileIds))
  } catch (error) {
    console.error("[images] could not sweep", error)
  }
}

export function startImageSweep() {
  void sweepImages()
  setInterval(() => void sweepImages(), EVERY_MS).unref()
}
