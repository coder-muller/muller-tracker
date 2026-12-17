import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/**
 * One row per email the API chose to send, grouped by a `bucket` string
 * (`confirm:<action>:<userId>`, `invite-workspace:<id>`, `invite:<id>`). Counting
 * rows inside a window gives caps that survive other rows being deleted, e.g.
 * an exhausted confirmation code being cleaned up.
 */
export const sendEvents = pgTable(
  "send_events",
  {
    id: text("id").primaryKey(),
    bucket: text("bucket").notNull(),
    createdAt: timestamp("created_at").notNull(),
  },
  (table) => [
    index("send_events_bucket_createdAt_idx").on(table.bucket, table.createdAt),
    // Housekeeping deletes by age alone.
    index("send_events_createdAt_idx").on(table.createdAt),
  ]
)
