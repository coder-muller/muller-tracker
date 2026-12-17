import { z } from "zod"

/**
 * What changed, never the data:
 * - `workspace`: the workspace itself (name, logo, owner label).
 * - `members`: who is in it and what each holds (joined, removed, access).
 * - `invitations`: the pending invitations.
 * - `me`: the receiver's own rights and workspaces (sent to one person).
 * Each one is also a new line in the audit log, which the client refreshes.
 */
const REALTIME_TOPICS = ["workspace", "members", "invitations", "me"] as const

export type RealtimeTopic = (typeof REALTIME_TOPICS)[number]

const topicSchema = z.enum(REALTIME_TOPICS)

/** A per-tab id: opaque, short, nothing that needs escaping in a frame. */
const ORIGIN_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

export const ORIGIN_HEADER = "x-realtime-origin"

/** The tab id from the header, or undefined when absent or malformed. */
export function parseOrigin(value: string | null | undefined) {
  return value && ORIGIN_PATTERN.test(value) ? value : undefined
}

/**
 * What travels through NOTIFY (limit 8000 bytes; this stays far below it).
 * Never workspace data: a client that hears about a change refetches through
 * the access-checked endpoints, so what it may read stays decided there.
 */
const notificationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("change"),
    workspaceId: z.string().min(1).max(100),
    topics: z.array(topicSchema).min(1).max(REALTIME_TOPICS.length),
    origin: z.string().regex(ORIGIN_PATTERN).optional(),
    /**
     * Who made the change. The origin is only echoed to this person's own
     * streams, so nobody can silence another member's refresh by forging it.
     */
    actorId: z.string().min(1).max(100).optional(),
    /**
     * Only this person's streams hear it: their own access. Without it, the
     * whole workspace does.
     */
    userId: z.string().min(1).max(100).optional(),
  }),
  // Closes a person's streams in a workspace; without `userId`, everyone's
  // (the workspace was deleted).
  z.object({
    kind: z.literal("revoke"),
    workspaceId: z.string().min(1).max(100),
    userId: z.string().min(1).max(100).optional(),
  }),
  // Something the platform admin's activity page counts happened outside any
  // workspace stream (an account, a sign-in, a workspace created). Only the
  // admins' streams hear it, and it carries nothing.
  z.object({ kind: z.literal("activity") }),
  // The listener's own liveness probe; carries nothing.
  z.object({ kind: z.literal("ping") }),
])

export type Notification = z.infer<typeof notificationSchema>

export function encodeNotification(notification: Notification) {
  return JSON.stringify(notification)
}

/** Anything not exactly our shape (another writer, a bad deploy) is dropped. */
export function parseNotification(raw: string): Notification | null {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return null
  }
  const parsed = notificationSchema.safeParse(json)
  return parsed.success ? parsed.data : null
}
