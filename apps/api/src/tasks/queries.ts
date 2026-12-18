import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
} from "drizzle-orm"

import { getDb } from "../db"
import { projects, taskEvents, taskImages, tasks } from "../db/schema"
import { ApiError } from "../http/errors"
import { loadDeliveries } from "./deliveries"
import { iso, notFound } from "./db-helpers"
import { parseImageKey } from "../images/policy"
import { signedImageUrl } from "../images/service"
import type { Executor } from "../workspaces/db"
import { scopeCondition, type ProjectScope } from "../workspaces/project-scope"
import { markOf, type WorkspaceMark } from "../workspaces/shared"
import { isId } from "./ids"
import {
  EVENTS_FIRST_PAGE,
  EVENTS_NEXT_PAGE,
  isTaskStatus,
  parseTaskCode,
  STATUS_ORDER,
  STATUS_RANK,
  taskCode,
  TASK_LIST_DEFAULT_LIMIT,
  TASK_LIST_MAX_LIMIT,
  TASK_STATUSES,
  type AgentAvatar,
  type AgentClient,
  type EventActorType,
  type EventKind,
  type Priority,
  type ProjectCounts,
  type TaskDetail,
  type TaskEventData,
  type TaskEventsPage,
  type TaskImage,
  type TaskListPage,
  type TaskRow,
  type TaskStatus,
  type WireProject,
  type WireTaskEvent,
} from "./shared"

export { iso, notFound } from "./db-helpers"

// ---------------------------------------------------------------------------
// Counts
// ---------------------------------------------------------------------------

function emptyCounts(): ProjectCounts {
  return { todo: 0, doing: 0, review: 0, approved: 0, done: 0 }
}

/**
 * Tasks per project and status in one grouped pass over the status index:
 * the rail's badges, the chips' counts and the all-projects totals come from
 * this single read.
 */
async function countsByProject(
  executor: Executor,
  organizationId: string,
  scope: ProjectScope
): Promise<Map<string, ProjectCounts>> {
  const rows = await executor
    .select({
      projectId: tasks.projectId,
      status: tasks.status,
      count: sql<number>`count(*)::int`,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.organizationId, organizationId),
        scopeCondition(tasks.projectId, scope)
      )
    )
    .groupBy(tasks.projectId, tasks.status)
  const byProject = new Map<string, ProjectCounts>()
  for (const row of rows) {
    const counts = byProject.get(row.projectId) ?? emptyCounts()
    counts[row.status] = row.count
    byProject.set(row.projectId, counts)
  }
  return byProject
}

function sumCounts(all: Iterable<ProjectCounts>): ProjectCounts {
  const total = emptyCounts()
  for (const counts of all) {
    for (const status of TASK_STATUSES) total[status] += counts[status]
  }
  return total
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export const projectColumns = {
  id: projects.id,
  key: projects.key,
  name: projects.name,
  markShape: projects.markShape,
  markPalette: projects.markPalette,
  logo: projects.logo,
  createdAt: iso(projects.createdAt),
  archivedAt: iso(projects.archivedAt),
}

export type ProjectRow = {
  id: string
  key: string
  name: string
  markShape: WorkspaceMark["shape"]
  markPalette: WorkspaceMark["palette"]
  logo: string | null
  createdAt: string
  archivedAt: string | null
}

export function toWireProject(
  row: ProjectRow,
  counts = emptyCounts()
): WireProject {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    mark: markOf(row),
    logo: row.logo,
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
    counts,
  }
}

/** The workspace's projects that are not archived, oldest first, with their counts. */
export async function listActiveProjects(
  executor: Executor,
  organizationId: string,
  scope: ProjectScope
): Promise<WireProject[]> {
  const [rows, counts] = await Promise.all([
    executor
      .select(projectColumns)
      .from(projects)
      .where(
        and(
          eq(projects.organizationId, organizationId),
          isNull(projects.archivedAt),
          scopeCondition(projects.id, scope)
        )
      )
      .orderBy(asc(projects.createdAt), asc(projects.id)),
    countsByProject(executor, organizationId, scope),
  ])
  return rows.map((row) => toWireProject(row, counts.get(row.id)))
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

type ListCursor = { status: TaskStatus; id: string }

function encodeListCursor(cursor: ListCursor) {
  return `${cursor.status}.${cursor.id}`
}

function decodeListCursor(value: string): ListCursor {
  const [status, id, ...rest] = value.split(".")
  if (!isTaskStatus(status) || !isId(id) || rest.length > 0) {
    throw new ApiError(400, "INVALID_CURSOR", "Invalid cursor")
  }
  return { status, id }
}

function clampListLimit(limit: number | undefined) {
  return Math.min(
    Math.max(Math.trunc(limit ?? TASK_LIST_DEFAULT_LIMIT), 1),
    TASK_LIST_MAX_LIMIT
  )
}

type ListRow = {
  id: string
  project_id: string
  number: number
  title: string
  status: TaskStatus
  priority: Priority
  image_count: number
  pr_url: string | null
  working: boolean
  claimed_by_name: string | null
  claimed_by_avatar: AgentAvatar | string | null
  claimed_at: string | null
  last_signal_at: string | null
  updated_at: string
}

export type ListInput = {
  organizationId: string
  /** One project, several (all but the archived ones), or null for every project. */
  projectIds: readonly string[] | null
  statuses: readonly TaskStatus[]
  cursor?: string | undefined
  limit?: number | undefined
}

/**
 * One keyset page, ordered by status rank and then newest first. Each status
 * is its own index range scan (`org, project, status, id desc`) capped at the
 * page size, so a page costs about one page of index entries however many
 * tasks the workspace has; the winners are then fetched by primary key, and
 * their print counts come from a correlated count over `task_images` only
 * for those rows.
 */
export async function listTasks(
  executor: Executor,
  input: ListInput
): Promise<{ items: TaskRow[]; nextCursor: string | null }> {
  const limit = clampListLimit(input.limit)
  const after = input.cursor ? decodeListCursor(input.cursor) : null
  const wanted = new Set(input.statuses)

  const projectFilter =
    input.projectIds === null
      ? sql``
      : input.projectIds.length === 1
        ? sql`and t.project_id = ${input.projectIds[0]}`
        : sql`and t.project_id = any(${sql.param([...input.projectIds])}::text[])`

  const branches = STATUS_ORDER.filter(
    (status) =>
      wanted.has(status) &&
      (!after || STATUS_RANK[status] >= STATUS_RANK[after.status])
  ).map(
    (status) => sql`(
      select t.id, ${STATUS_RANK[status]}::int as rank
      from tasks t
      where t.organization_id = ${input.organizationId}
        ${projectFilter}
        and t.status = ${status}
        ${after && after.status === status ? sql`and t.id < ${after.id}` : sql``}
      order by t.id desc
      limit ${limit + 1}
    )`
  )
  if (branches.length === 0) return { items: [], nextCursor: null }

  // The page's ids are picked first (index-only where it can), then each is
  // fetched by primary key through a lateral join: it keeps the planner from
  // reading the whole table to hash-join 200 rows.
  const rows = await executor.execute<ListRow>(sql`
    select r.*
    from (
      select u.id, u.rank
      from (${sql.join(branches, sql` union all `)}) u
      order by u.rank, u.id desc
      limit ${limit + 1}
    ) k
    cross join lateral (
      select
        t.id, t.project_id, t.number, t.title, t.status, t.priority, t.pr_url,
        t.claimed_by_name, t.claimed_by_avatar,
        (t.status = 'doing' and t.lease_expires_at > now()) as working,
        (select count(*)::int from task_images i where i.task_id = t.id) as image_count,
        ${iso(sql`case when t.status = 'doing' then t.status_changed_at end`)} as claimed_at,
        ${iso(sql`t.last_signal_at`)} as last_signal_at,
        ${iso(sql`t.updated_at`)} as updated_at
      from tasks t
      where t.id = k.id
      limit 1
    ) r
    order by k.rank, k.id desc
  `)

  const page = [...rows]
  const more = page.length > limit
  if (more) page.length = limit
  const last = page.at(-1)
  return {
    items: page.map(toRow),
    nextCursor:
      more && last
        ? encodeListCursor({ status: last.status, id: last.id })
        : null,
  }
}

function toRow(row: ListRow): TaskRow {
  return {
    id: row.id,
    projectId: row.project_id,
    number: row.number,
    title: row.title,
    status: row.status,
    priority: row.priority,
    imageCount: row.image_count,
    prUrl: row.pr_url,
    working: row.working,
    claimedByName: row.claimed_by_name,
    claimedByAvatar: jsonOf<AgentAvatar>(row.claimed_by_avatar),
    claimedAt: row.claimed_at,
    lastSignalAt: row.last_signal_at,
    updatedAt: row.updated_at,
  }
}

/** A jsonb value as an object: raw `execute` may hand it back as text. */
function jsonOf<T>(value: T | string | null | undefined): T | null {
  if (value === null || value === undefined) return null
  if (typeof value !== "string") return value
  try {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- written by us as this very shape
    return JSON.parse(value) as T
  } catch {
    return null
  }
}

/** The projects a list over every project covers: all of them but the archived. */
async function activeProjectScope(
  executor: Executor,
  organizationId: string,
  scope: ProjectScope
): Promise<string[] | null> {
  const rows = await executor
    .select({
      id: projects.id,
      archived: sql<boolean>`${projects.archivedAt} is not null`,
    })
    .from(projects)
    .where(
      and(
        eq(projects.organizationId, organizationId),
        scopeCondition(projects.id, scope)
      )
    )
  // Nothing archived and no limit: nothing to leave out, so no filter at all.
  if (scope === null && !rows.some((row) => row.archived)) return null
  return rows.filter((row) => !row.archived).map((row) => row.id)
}

export async function listTasksPage(
  executor: Executor,
  input: {
    organizationId: string
    /** What the caller may see; every project id asked for is checked against it. */
    scope: ProjectScope
    /** A project id, or "all". */
    project: string
    statuses: readonly TaskStatus[]
    cursor?: string | undefined
    limit?: number | undefined
  }
): Promise<TaskListPage> {
  const all = input.project === "all"
  const [projectIds, counts] = await Promise.all([
    all
      ? activeProjectScope(executor, input.organizationId, input.scope)
      : Promise.resolve([input.project]),
    // Counts ride only on the first page: later pages are scrolling.
    input.cursor
      ? Promise.resolve(null)
      : countsByProject(executor, input.organizationId, input.scope),
  ])
  const page = await listTasks(executor, {
    organizationId: input.organizationId,
    projectIds,
    statuses: input.statuses,
    cursor: input.cursor,
    limit: input.limit,
  })
  if (!counts) return page
  return {
    ...page,
    counts: all
      ? sumCounts(
          projectIds === null
            ? counts.values()
            : projectIds.flatMap((id) => counts.get(id) ?? [])
        )
      : (counts.get(input.project) ?? emptyCounts()),
  }
}

// ---------------------------------------------------------------------------
// Resolving what a person or an agent typed
// ---------------------------------------------------------------------------

export type TaskRef = {
  id: string
  projectId: string
  number: number
  projectKey: string
  code: string
}

/** A task by id or by code (`CAL-14`), inside one workspace. */
export async function resolveTask(
  executor: Executor,
  organizationId: string,
  ref: string,
  scope: ProjectScope
): Promise<TaskRef> {
  const trimmed = ref.trim()
  const code = parseTaskCode(trimmed)
  const where = code
    ? and(
        eq(projects.organizationId, organizationId),
        eq(projects.key, code.key),
        eq(tasks.number, code.number),
        scopeCondition(tasks.projectId, scope)
      )
    : isId(trimmed)
      ? and(
          eq(tasks.organizationId, organizationId),
          eq(tasks.id, trimmed),
          scopeCondition(tasks.projectId, scope)
        )
      : undefined
  if (!where) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      `No task matches "${trimmed.slice(0, 60)}": use its id or a code like CAL-14`
    )
  }
  const [row] = await executor
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      number: tasks.number,
      projectKey: projects.key,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(where)
    .limit(1)
  if (!row) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      `Task ${trimmed.slice(0, 60)} not found: check the code with list_tasks`
    )
  }
  return { ...row, code: taskCode(row.projectKey, row.number) }
}

/** A project by id or by key (`CAL`), inside one workspace. */
export async function resolveProject(
  executor: Executor,
  organizationId: string,
  ref: string,
  scope: ProjectScope,
  { allowArchived = false }: { allowArchived?: boolean } = {}
) {
  const trimmed = ref.trim()
  const byKey = trimmed.toUpperCase()
  const [row] = await executor
    .select({
      id: projects.id,
      key: projects.key,
      name: projects.name,
      archivedAt: projects.archivedAt,
    })
    .from(projects)
    .where(
      and(
        eq(projects.organizationId, organizationId),
        scopeCondition(projects.id, scope),
        isId(trimmed) ? eq(projects.id, trimmed) : eq(projects.key, byKey)
      )
    )
    .limit(1)
  if (!row || (!allowArchived && row.archivedAt)) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      `Project "${trimmed.slice(0, 60)}" not found: list the projects with list_projects`
    )
  }
  return row
}

/** Throws 404 unless the task exists in this workspace. */
export async function assertTaskExists(
  executor: Executor,
  organizationId: string,
  taskId: string,
  scope: ProjectScope
) {
  const [row] = await executor
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, taskId),
        eq(tasks.organizationId, organizationId),
        scopeCondition(tasks.projectId, scope)
      )
    )
    .limit(1)
  if (!row) notFound()
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

type EventRow = {
  id: string
  kind: EventKind
  actorType: EventActorType
  actorName: string
  actorAvatar: AgentAvatar | null
  actorClient: AgentClient | null
  body: string | null
  data: TaskEventData | null
  createdAt: string
}

const eventColumns = {
  id: taskEvents.id,
  kind: taskEvents.kind,
  actorType: taskEvents.actorType,
  actorName: taskEvents.actorName,
  actorAvatar: taskEvents.actorAvatar,
  actorClient: taskEvents.actorClient,
  body: taskEvents.body,
  data: taskEvents.data,
  createdAt: iso(taskEvents.createdAt),
}

function toWireEvent(row: EventRow): WireTaskEvent {
  return {
    ...row,
    actorAvatar: row.actorAvatar ?? null,
    actorClient: row.actorClient ?? null,
    data: row.data ?? null,
  }
}

/** The signed GET URLs of a task's prints, signed together (no network, no N+1). */
export async function signTaskImages(
  rows: readonly { id: string; key: string; width: number; height: number }[]
): Promise<TaskImage[]> {
  return Promise.all(
    rows.map(async (row) => {
      const parsed = parseImageKey(row.key)
      const url = parsed ? (await signedImageUrl(parsed)).url : ""
      return { id: row.id, url, width: row.width, height: row.height }
    })
  )
}

export async function loadTaskDetail(
  organizationId: string,
  taskId: string,
  scope: ProjectScope
): Promise<TaskDetail> {
  const db = getDb()
  const [[row], images, [latest]] = await Promise.all([
    db
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        projectKey: projects.key,
        number: tasks.number,
        title: tasks.title,
        description: tasks.description,
        status: tasks.status,
        priority: tasks.priority,
        prUrl: tasks.prUrl,
        working: sql<boolean>`(${tasks.status} = 'doing' and ${tasks.leaseExpiresAt} > now())`,
        claimedByName: tasks.claimedByName,
        claimedByAvatar: tasks.claimedByAvatar,
        claimedByClient: tasks.claimedByClient,
        leaseExpiresAt: iso(tasks.leaseExpiresAt),
        lastSignalAt: iso(tasks.lastSignalAt),
        createdByName: tasks.createdByName,
        createdByKeyId: tasks.createdByKeyId,
        createdByAvatar: tasks.createdByAvatar,
        createdAt: iso(tasks.createdAt),
        statusChangedAt: iso(tasks.statusChangedAt),
        updatedAt: iso(tasks.updatedAt),
        eventCount: sql<number>`(select count(*)::int from ${taskEvents} where ${taskEvents.taskId} = ${tasks.id})`,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(
        and(
          eq(tasks.organizationId, organizationId),
          eq(tasks.id, taskId),
          scopeCondition(tasks.projectId, scope)
        )
      )
      .limit(1),
    db
      .select({
        id: taskImages.id,
        key: taskImages.key,
        width: taskImages.width,
        height: taskImages.height,
      })
      .from(taskImages)
      .where(eq(taskImages.taskId, taskId))
      .orderBy(taskImages.position),
    db
      .select(eventColumns)
      .from(taskEvents)
      .where(eq(taskEvents.taskId, taskId))
      .orderBy(desc(taskEvents.id))
      .limit(1),
  ])
  if (!row) return notFound()
  // After the scoped read above: a task the person cannot see never gets here.
  const deliveries = await loadDeliveries(db, taskId)

  return {
    id: row.id,
    projectId: row.projectId,
    projectKey: row.projectKey,
    code: taskCode(row.projectKey, row.number),
    number: row.number,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    imageCount: images.length,
    prUrl: row.prUrl,
    working: row.working,
    claimedByName: row.claimedByName,
    claimedByAvatar: row.claimedByAvatar ?? null,
    claimedAt: row.claimedByName ? row.statusChangedAt : null,
    lastSignalAt: row.lastSignalAt,
    updatedAt: row.updatedAt,
    images: await signTaskImages(images),
    claim: row.claimedByName
      ? {
          name: row.claimedByName,
          avatar: row.claimedByAvatar ?? null,
          client: row.claimedByClient ?? null,
          claimedAt: row.statusChangedAt,
          leaseExpiresAt: row.leaseExpiresAt,
          lastSignalAt: row.lastSignalAt,
        }
      : null,
    createdBy: {
      name: row.createdByName,
      agent: row.createdByKeyId !== null,
      avatar: row.createdByAvatar ?? null,
    },
    createdAt: row.createdAt,
    statusChangedAt: row.statusChangedAt,
    eventCount: row.eventCount,
    latestEvent: latest ? toWireEvent(latest) : null,
    delivery: deliveries.delivery,
    earlierDeliveries: deliveries.earlier,
  }
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

function clampEventsLimit(limit: number | undefined, hasCursor: boolean) {
  const wanted = limit ?? (hasCursor ? EVENTS_NEXT_PAGE : EVENTS_FIRST_PAGE)
  return Math.min(Math.max(Math.trunc(wanted), 1), 100)
}

/** Newest first, keyset on the event id (a UUIDv7, so id order is time order). */
/** The newest event where a person returned the task with a comment, wherever it sits in the history. */
export async function latestReturnEvent(
  executor: Executor,
  input: { organizationId: string; taskId: string }
): Promise<WireTaskEvent | null> {
  const [row] = await executor
    .select(eventColumns)
    .from(taskEvents)
    .where(
      and(
        eq(taskEvents.taskId, input.taskId),
        eq(taskEvents.organizationId, input.organizationId),
        eq(taskEvents.kind, "status"),
        sql`${taskEvents.data} ->> 'returned' = 'true'`,
        isNotNull(taskEvents.body)
      )
    )
    .orderBy(desc(taskEvents.id))
    .limit(1)
  return row ? toWireEvent(row) : null
}

export async function listEvents(
  executor: Executor,
  input: {
    organizationId: string
    taskId: string
    cursor?: string | undefined
    limit?: number | undefined
  }
): Promise<TaskEventsPage> {
  if (input.cursor !== undefined && !isId(input.cursor)) {
    throw new ApiError(400, "INVALID_CURSOR", "Invalid cursor")
  }
  const limit = clampEventsLimit(input.limit, input.cursor !== undefined)
  const conditions: (SQL | undefined)[] = [
    eq(taskEvents.taskId, input.taskId),
    eq(taskEvents.organizationId, input.organizationId),
    input.cursor ? lt(taskEvents.id, input.cursor) : undefined,
  ]
  const rows = await executor
    .select(eventColumns)
    .from(taskEvents)
    .where(and(...conditions))
    .orderBy(desc(taskEvents.id))
    .limit(limit + 1)

  const more = rows.length > limit
  const items = (more ? rows.slice(0, limit) : rows).map(toWireEvent)
  return { items, nextCursor: more ? (items.at(-1)?.id ?? null) : null }
}
