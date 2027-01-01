import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

/**
 * Which file of Müller Upload each image key is. A file has one key at a time
 * and moves to another by changing it here: `tmp/…` while nothing points at
 * it, its final key with the record that does, `trash/…` until the service has
 * deleted it.
 */
export const storedFiles = pgTable(
  "stored_files",
  {
    key: text("key").primaryKey(),
    fileId: text("file_id").notNull(),
    /** When it got this key. */
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex("storedFiles_fileId_uidx").on(table.fileId)]
)
