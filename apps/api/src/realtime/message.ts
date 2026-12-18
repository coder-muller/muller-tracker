import { z } from "zod"

/**
 * What changed in a workspace, as every member sees it. `workspace` is its
 * data and the caller's own rights in it, `members` the people and what each
 * holds, `invitations` the pending invitations (which the members query
 * carries), `audit` a new entry in its audit log (the signal carries no
 * entry: the ones who may read the log refetch it), `projects` the workspace's
 * projects, `tasks` its tasks and their history (the signal names the task ids
 * touched in `targets`).
 */
const WORKSPACE_TOPICS = [
  "workspace",
  "members",
  "invitations",
  "audit",
  "projects",
  "tasks",
] as const

/**
 * What changed for one person, whatever the workspace: `workspaces` the list
 * of workspaces they belong to, `session` which workspace is active (or
 * whether the session still is), `invitations` the inbox, `account` their name
 * and address, `security` their sessions and passkeys.
 */
const USER_TOPICS = [
  "workspaces",
  "session",
  "invitations",
  "account",
  "security",
] as const

export type WorkspaceTopic = (typeof WORKSPACE_TOPICS)[number]
export type UserTopic = (typeof USER_TOPICS)[number]

const workspaceTopicSchema = z.enum(WORKSPACE_TOPICS)
const userTopicSchema = z.enum(USER_TOPICS)

/** A per-tab id: opaque, short, nothing that needs escaping in a frame. */
const ORIGIN_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

export const ORIGIN_HEADER = "x-realtime-origin"

/** The tab id from the header, or undefined when absent or malformed. */
export function parseOrigin(value: string | null | undefined) {
  return value && ORIGIN_PATTERN.test(value) ? value : undefined
}

/** The most record ids one signal names; a bigger change names none. */
export const MAX_TARGETS = 100

// Record ids are short random strings (36-character UUIDs at most); 64 leaves
// room, keeps 100 of them well under NOTIFY's 8000 bytes, and nothing we
// write has a control character.
const targetSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((id) => !/\p{Cc}/u.test(id), "Not a plausible record id")

/**
 * What travels through NOTIFY (limit 8000 bytes; this stays far below it).
 * Never data: member emails are only for those who may read them, so a client
 * that hears about a change refetches through the access-checked endpoints.
 */
const notificationSchema = z.discriminatedUnion("kind", [
  // Something changed in a workspace: the workspace room hears it.
  z.object({
    kind: z.literal("change"),
    workspaceId: z.string().min(1).max(100),
    topics: z.array(workspaceTopicSchema).min(1).max(WORKSPACE_TOPICS.length),
    origin: z.string().regex(ORIGIN_PATTERN).optional(),
    /**
     * Who made the change. The origin is only echoed to this person's own
     * streams, so nobody can silence another member's refresh by forging it.
     */
    actorId: z.string().min(1).max(100).optional(),
    /** Only this person's streams hear it. Without it, the whole workspace does. */
    userId: z.string().min(1).max(100).optional(),
    /**
     * The records a `members` or `invitations` change touched (member and
     * invitation ids); the other topics ignore it. Absent means "anything may have changed" (a bigger
     * change than MAX_TARGETS records, or a writer that does not say).
     */
    targets: z.array(targetSchema).min(1).max(MAX_TARGETS).optional(),
    /**
     * The projects the change is about. A stream of someone limited to some
     * projects only hears a change that touches one of theirs; absent means it
     * is not about a project (everyone hears it).
     */
    projects: z.array(targetSchema).min(1).max(MAX_TARGETS).optional(),
  }),
  // Something changed for one person: only their user room hears it.
  z.object({
    kind: z.literal("user"),
    userId: z.string().min(1).max(100),
    topics: z.array(userTopicSchema).min(1).max(USER_TOPICS.length),
    origin: z.string().regex(ORIGIN_PATTERN).optional(),
    actorId: z.string().min(1).max(100).optional(),
  }),
  // Closes a person's streams in a workspace; without `userId`, everyone's
  // (the workspace was deleted).
  z.object({
    kind: z.literal("revoke"),
    workspaceId: z.string().min(1).max(100),
    userId: z.string().min(1).max(100).optional(),
  }),
  // Closes all of a person's streams (the account was deleted or suspended).
  z.object({
    kind: z.literal("revoke-user"),
    userId: z.string().min(1).max(100),
  }),
  // Something the platform admin's activity page counts happened outside any
  // workspace room (an account, a sign-in, a workspace created). Only the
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
