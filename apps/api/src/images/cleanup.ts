import { or, sql } from "drizzle-orm"

import { getDb } from "../db"
import { storedFiles } from "../db/schema"
import { trashKey } from "./objects"
import { workspacePrefixes, userPrefixes } from "./policy"
import { deleteOldObjects } from "./r2"
import { sweepImages } from "./sweep"

/**
 * Deletes everything stored under these prefixes (or whole keys), after the
 * rows that pointed at it are gone. Never fails the request: what is left here
 * nobody can reach, and the hourly sweep comes back for it.
 */
export async function deleteImages(prefixes: string[]) {
  if (prefixes.length === 0) return
  const results = await Promise.allSettled([
    getDb()
      .update(storedFiles)
      .set({ key: trashKey })
      .where(
        or(
          ...prefixes.map(
            (prefix) => sql`starts_with(${storedFiles.key}, ${prefix})`
          )
        )
      ),
    ...prefixes.map(deleteOldObjects),
  ])
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("[images] could not clear stored images", result.reason)
    }
  }
  void sweepImages()
}

export const deleteOwnedImages = (owners: {
  userId?: string
  workspaceIds?: string[]
}) =>
  deleteImages([
    ...(owners.userId ? userPrefixes(owners.userId) : []),
    ...(owners.workspaceIds ?? []).flatMap(workspacePrefixes),
  ])
