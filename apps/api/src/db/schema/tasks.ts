import { sql } from "drizzle-orm"
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core"

import {
  DELIVERY_CAPTION_MAX,
  DELIVERY_ITEMS_MAX,
  DELIVERY_NOTES_MAX,
  DESCRIPTION_MAX,
  EVENT_ACTOR_TYPES,
  EVENT_BODY_MAX,
  EVENT_KINDS,
  PR_URL_SQL_PATTERN,
  PRIORITIES,
  PROJECT_KEY_SQL_PATTERN,
  PROJECT_NAME_MAX,
  TASK_STATUSES,
  TITLE_MAX,
  type AgentAvatar,
  type AgentClient,
  type EventActorType,
  type EventKind,
  type Priority,
  type TaskEventData,
  type TaskStatus,
} from "../../tasks/shared"
import {
  DEFAULT_MARK_PALETTE,
  DEFAULT_MARK_SHAPE,
  MARK_PALETTES,
  MARK_SHAPES,
  type MarkPalette,
  type MarkShape,
} from "../../workspaces/shared"
import { users, workspaces } from "./auth"

/** `column in ('a', 'b')` for a check constraint over a closed list. */
const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} in (${sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `
  )})`

/**
 * Everything the tracker stores lives here, apart from `auth.ts` (which
 * `auth:generate` overwrites), so its hand-written checks and partial indexes
 * survive. Ids are UUIDv7 text: ordering by id is ordering by time, which is
 * what the keyset cursors rely on.
 */
export const projects = pgTable(
  "projects",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** 2-5 letters A-Z, unique per workspace, fixed after creation. */
    key: text("key").notNull(),
    name: text("name").notNull(),
    markShape: text("mark_shape")
      .$type<MarkShape>()
      .default(DEFAULT_MARK_SHAPE)
      .notNull(),
    markPalette: text("mark_palette")
      .$type<MarkPalette>()
      .default(DEFAULT_MARK_PALETTE)
      .notNull(),
    /** An uploaded logo (`/api/images/...`); null shows the drawn mark. */
    logo: text("logo"),
    /** The number the next task gets; allocated by one atomic UPDATE. */
    nextNumber: integer("next_number").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    // Keys of archived projects stay reserved: task codes are never reused.
    uniqueIndex("projects_organizationId_key_uidx").on(
      table.organizationId,
      table.key
    ),
    index("projects_organizationId_active_idx")
      .on(table.organizationId)
      .where(sql`${table.archivedAt} is null`),
    check(
      "projects_key_format",
      sql`${table.key} ~ ${sql.raw(`'${PROJECT_KEY_SQL_PATTERN}'`)}`
    ),
    check(
      "projects_name_length",
      sql`char_length(${table.name}) between 1 and ${sql.raw(String(PROJECT_NAME_MAX))}`
    ),
    check("projects_mark_shape_known", oneOf(table.markShape, MARK_SHAPES)),
    check(
      "projects_mark_palette_known",
      oneOf(table.markPalette, MARK_PALETTES)
    ),
    check("projects_next_number_positive", sql`${table.nextNumber} >= 1`),
  ]
)

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Per project, from 1, never reused (see `projects.next_number`). */
    number: integer("number").notNull(),
    title: text("title").notNull(),
    /** Markdown. */
    description: text("description").default("").notNull(),
    status: text("status").$type<TaskStatus>().default("todo").notNull(),
    priority: text("priority").$type<Priority>().default("none").notNull(),
    /** A GitHub pull request URL; the app never talks to GitHub. */
    prUrl: text("pr_url"),
    /** The pull request's head when the task entered "Para revisar"; null when the app could not read it. */
    reviewHeadSha: text("review_head_sha"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Who created it, as it read then (a person or an agent's key name). */
    createdByName: text("created_by_name").notNull(),
    /** Set when an agent created it through MCP. */
    createdByKeyId: text("created_by_key_id"),
    /** How that agent looked when it made the task. */
    createdByAvatar: jsonb("created_by_avatar").$type<AgentAvatar>(),
    /** The agent key holding the claim; no foreign key so history outlives the key. */
    claimedByKeyId: text("claimed_by_key_id"),
    claimedByName: text("claimed_by_name"),
    /** The holder's look and program, kept with the claim (they follow the key while it holds the task). */
    claimedByAvatar: jsonb("claimed_by_avatar").$type<AgentAvatar>(),
    claimedByClient: jsonb("claimed_by_client").$type<AgentClient>(),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastSignalAt: timestamp("last_signal_at", { withTimezone: true }),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("tasks_projectId_number_uidx").on(
      table.projectId,
      table.number
    ),
    // One project's list, status by status, newest first.
    index("tasks_org_project_status_id_idx").on(
      table.organizationId,
      table.projectId,
      table.status,
      sql`${table.id} desc`
    ),
    // The every-project list.
    index("tasks_org_status_id_idx").on(
      table.organizationId,
      table.status,
      sql`${table.id} desc`
    ),
    // The lease sweep only ever looks at tasks somebody is working on.
    index("tasks_lease_expires_idx")
      .on(table.leaseExpiresAt)
      .where(sql`${table.status} = 'doing'`),
    check("tasks_status_known", oneOf(table.status, TASK_STATUSES)),
    check("tasks_priority_known", oneOf(table.priority, PRIORITIES)),
    check(
      "tasks_title_length",
      sql`char_length(${table.title}) between 1 and ${sql.raw(String(TITLE_MAX))}`
    ),
    check(
      "tasks_description_length",
      sql`char_length(${table.description}) <= ${sql.raw(String(DESCRIPTION_MAX))}`
    ),
    check("tasks_number_positive", sql`${table.number} >= 1`),
    check(
      "tasks_pr_url_format",
      sql`${table.prUrl} is null or ${table.prUrl} ~ ${sql.raw(`'${PR_URL_SQL_PATTERN}'`)}`
    ),
    // A claim only exists while the task is being worked on.
    check(
      "tasks_claim_only_when_doing",
      sql`${table.status} = 'doing' or (${table.claimedByKeyId} is null and ${table.claimedByName} is null and ${table.claimedByAvatar} is null and ${table.claimedByClient} is null and ${table.leaseExpiresAt} is null)`
    ),
  ]
)

export const taskImages = pgTable(
  "task_images",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    /** The final R2 key (`workspaces/{workspaceId}/task/{uuid}.{ext}`). */
    key: text("key").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    bytes: integer("bytes").notNull(),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("taskImages_taskId_position_idx").on(table.taskId, table.position),
    uniqueIndex("taskImages_key_uidx").on(table.key),
    check(
      "taskImages_size_positive",
      sql`${table.width} > 0 and ${table.height} > 0 and ${table.bytes} > 0`
    ),
  ]
)

/**
 * What an agent handed in with a request for review: one row per round, so a
 * task sent back and submitted again keeps every one. The agent is kept as it
 * looked then (no foreign key), like the history does.
 */
export const taskDeliveries = pgTable(
  "task_deliveries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    /** 1 for the first request for review of the task. */
    round: integer("round").notNull(),
    actorKeyId: text("actor_key_id"),
    actorName: text("actor_name").notNull(),
    actorAvatar: jsonb("actor_avatar").$type<AgentAvatar>(),
    actorClient: jsonb("actor_client").$type<AgentClient>(),
    /** What changed, in Markdown. */
    summary: text("summary").notNull(),
    verified: jsonb("verified").$type<string[]>().default([]).notNull(),
    notVerified: jsonb("not_verified").$type<string[]>().default([]).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("taskDeliveries_taskId_round_uidx").on(
      table.taskId,
      table.round
    ),
    check("taskDeliveries_round_positive", sql`${table.round} >= 1`),
    check(
      "taskDeliveries_summary_length",
      sql`char_length(${table.summary}) between 1 and ${sql.raw(String(DESCRIPTION_MAX))}`
    ),
    check(
      "taskDeliveries_notes_length",
      sql`${table.notes} is null or char_length(${table.notes}) <= ${sql.raw(String(DELIVERY_NOTES_MAX))}`
    ),
    check(
      "taskDeliveries_lists_size",
      sql`jsonb_typeof(${table.verified}) = 'array' and jsonb_array_length(${table.verified}) <= ${sql.raw(String(DELIVERY_ITEMS_MAX))} and jsonb_typeof(${table.notVerified}) = 'array' and jsonb_array_length(${table.notVerified}) <= ${sql.raw(String(DELIVERY_ITEMS_MAX))}`
    ),
  ]
)

/** The screenshots of a delivery, in the order the agent gave them. */
export const taskDeliveryImages = pgTable(
  "task_delivery_images",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    deliveryId: text("delivery_id")
      .notNull()
      .references(() => taskDeliveries.id, { onDelete: "cascade" }),
    /** The final R2 key (`workspaces/{workspaceId}/delivery/{uuid}.{ext}`). */
    key: text("key").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    caption: text("caption").default("").notNull(),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("taskDeliveryImages_deliveryId_position_idx").on(
      table.deliveryId,
      table.position
    ),
    uniqueIndex("taskDeliveryImages_key_uidx").on(table.key),
    check(
      "taskDeliveryImages_size_positive",
      sql`${table.width} > 0 and ${table.height} > 0 and ${table.bytes} > 0`
    ),
    check(
      "taskDeliveryImages_caption_length",
      sql`char_length(${table.caption}) <= ${sql.raw(String(DELIVERY_CAPTION_MAX))}`
    ),
  ]
)

/**
 * An upload slot handed out by `upload_delivery_image` and not attached yet.
 * It ties the id to the agent key and the task it was issued for; attaching
 * consumes the row, so an id works once. Rows of uploads never attached are
 * swept when the same task asks for a new slot.
 */
export const taskDeliveryUploads = pgTable(
  "task_delivery_uploads",
  {
    /** The id the agent holds: `{uuid}.{ext}`. */
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    /** The agent key that asked for the slot (no foreign key, like the history). */
    actorKeyId: text("actor_key_id").notNull(),
    /** The tmp R2 key the file is PUT to. */
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("taskDeliveryUploads_taskId_idx").on(table.taskId)]
)

/** The history of a task, newest first by id. Kept apart from the audit log. */
export const taskEvents = pgTable(
  "task_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    actorType: text("actor_type").$type<EventActorType>().notNull(),
    actorUserId: text("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** The agent's key; no foreign key so history outlives a revoked key. */
    actorKeyId: text("actor_key_id"),
    /** The name when it happened, so the history reads after a rename or removal. */
    actorName: text("actor_name").notNull(),
    /** The agent's look and program as they were then, so history reads right after a rename or revoke. */
    actorAvatar: jsonb("actor_avatar").$type<AgentAvatar>(),
    actorClient: jsonb("actor_client").$type<AgentClient>(),
    kind: text("kind").$type<EventKind>().notNull(),
    /** A comment or a progress note. */
    body: text("body"),
    data: jsonb("data").$type<TaskEventData>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("taskEvents_taskId_id_idx").on(table.taskId, sql`${table.id} desc`),
    check(
      "taskEvents_actor_type_known",
      oneOf(table.actorType, EVENT_ACTOR_TYPES)
    ),
    check("taskEvents_kind_known", oneOf(table.kind, EVENT_KINDS)),
    check(
      "taskEvents_body_length",
      sql`${table.body} is null or char_length(${table.body}) <= ${sql.raw(String(EVENT_BODY_MAX))}`
    ),
  ]
)
