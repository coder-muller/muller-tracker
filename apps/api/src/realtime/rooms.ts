import { MAX_STREAMS, MAX_STREAMS_PER_USER } from "./constants"
import type { ProjectScope } from "../workspaces/project-scope"
import type { Notification, UserTopic, WorkspaceTopic } from "./message"

/** What an open stream is told; the route turns each into an SSE frame. */
export type RoomEvent =
  | {
      type: "change"
      room: "workspace"
      topics: WorkspaceTopic[]
      at: number
      origin: string | undefined
      /** Records touched; undefined means anything may have changed. */
      targets?: string[] | undefined
    }
  | {
      type: "change"
      room: "user"
      topics: UserTopic[]
      at: number
      origin: string | undefined
    }
  /** Notifications may have been missed: refetch everything. */
  | { type: "resync" }
  | { type: "revoked" }

export type RoomSubscriber = (event: RoomEvent) => void

/**
 * One open stream. It always sits in its person's user room and, when the tab
 * is looking at a workspace, in that workspace's room too.
 */
type Entry = {
  userId: string
  workspaceId: string | null
  /**
   * The projects this person saw when the stream opened (null: every one). A
   * change in access closes their streams, so a stream never outlives it.
   */
  projectScope: ProjectScope
  send: RoomSubscriber
}

/**
 * What a platform admin's activity stream hears: only that something
 * happened somewhere (never which workspace, who or what), or that signals
 * may have been missed.
 */
export type AdminEvent = { type: "activity" } | { type: "resync" }

type AdminEntry = { userId: string; send: (event: AdminEvent) => void }

type Rooms = {
  /** workspaceId -> the open streams of this process for that workspace */
  byWorkspace: Map<string, Set<Entry>>
  /** userId -> the open streams of this process for that person */
  byUser: Map<string, Set<Entry>>
  /** The open admin activity streams of this process. */
  admins: Set<AdminEntry>
  /** userId -> how many streams of any kind this process holds for them */
  held: Map<string, number>
  count: number
}

// On globalThis because `bun --hot` re-evaluates modules and would strand the
// streams held by the previous copy.
const globalRef = globalThis as typeof globalThis & {
  trackerRealtimeRooms?: Rooms
}

function rooms(): Rooms {
  globalRef.trackerRealtimeRooms ??= {
    byWorkspace: new Map(),
    byUser: new Map(),
    admins: new Set(),
    held: new Map(),
    count: 0,
  }
  return globalRef.trackerRealtimeRooms
}

export function isAtCapacity() {
  return rooms().count >= MAX_STREAMS
}

/** Whether this person holds as many streams as one person may. */
export function isUserAtCapacity(userId: string) {
  return (rooms().held.get(userId) ?? 0) >= MAX_STREAMS_PER_USER
}

function hold(state: Rooms, userId: string) {
  state.count += 1
  state.held.set(userId, (state.held.get(userId) ?? 0) + 1)
}

function drop(state: Rooms, userId: string) {
  state.count -= 1
  const left = (state.held.get(userId) ?? 1) - 1
  if (left <= 0) state.held.delete(userId)
  else state.held.set(userId, left)
}

/**
 * Returns the single release function, or null when the process (or this
 * person) already holds as many streams as allowed. Releasing twice is
 * harmless. A stream counts once, however many rooms it sits in.
 */
export function subscribe(
  userId: string,
  workspaceId: string | null,
  send: RoomSubscriber,
  projectScope: ProjectScope = null
): (() => void) | null {
  const state = rooms()
  if (state.count >= MAX_STREAMS || isUserAtCapacity(userId)) return null

  const entry: Entry = { userId, workspaceId, projectScope, send }
  let mine = state.byUser.get(userId)
  if (!mine) {
    mine = new Set()
    state.byUser.set(userId, mine)
  }
  mine.add(entry)
  if (workspaceId !== null) {
    let room = state.byWorkspace.get(workspaceId)
    if (!room) {
      room = new Set()
      state.byWorkspace.set(workspaceId, room)
    }
    room.add(entry)
  }
  hold(state, userId)

  return () => {
    const own = state.byUser.get(userId)
    if (!own?.delete(entry)) return
    drop(state, userId)
    if (own.size === 0) state.byUser.delete(userId)
    if (workspaceId !== null) {
      const room = state.byWorkspace.get(workspaceId)
      room?.delete(entry)
      if (room?.size === 0) state.byWorkspace.delete(workspaceId)
    }
  }
}

/**
 * An admin activity stream. Counts against the same limits as the workspace
 * streams; null when the process (or this person) is full.
 */
export function subscribeAdmin(
  userId: string,
  send: (event: AdminEvent) => void
): (() => void) | null {
  const state = rooms()
  if (state.count >= MAX_STREAMS || isUserAtCapacity(userId)) return null

  const entry: AdminEntry = { userId, send }
  state.admins.add(entry)
  hold(state, userId)

  return () => {
    if (!state.admins.delete(entry)) return
    drop(state, userId)
  }
}

function deliverAdmins(event: AdminEvent) {
  for (const entry of Array.from(rooms().admins)) {
    try {
      entry.send(event)
    } catch {
      // A dead stream cleans itself up.
    }
  }
}

/**
 * Hands `eventFor(entry)` to each stream of the room that `wants` it. The
 * room's set is walked as it is: a subscriber that closes itself leaves it
 * mid-walk, which a `Set` iteration tolerates (nothing joins while we are in
 * here). One event object is built per audience by the caller, not per
 * stream, so the route can encode its frame once.
 */
function deliver(
  room: Iterable<Entry>,
  eventFor: (entry: Entry) => RoomEvent,
  wants?: (entry: Entry) => boolean
) {
  for (const entry of room) {
    if (wants && !wants(entry)) continue
    try {
      entry.send(eventFor(entry))
    } catch {
      // A dead stream cleans itself up; one never blocks the others.
    }
  }
}

/**
 * The event for the actor's own streams (which alone learn, and skip, their
 * origin) and the one every other stream gets: two objects per change.
 */
function changeEvents(
  build: (origin: string | undefined) => RoomEvent,
  actorId: string | undefined,
  origin: string | undefined
) {
  const others = build(undefined)
  const actor = origin === undefined ? others : build(origin)
  return (entry: Entry) =>
    actorId !== undefined && entry.userId === actorId ? actor : others
}

/**
 * Whether a stream limited to `scope` hears a change about `projects`: a
 * change that names no project is for everyone.
 */
function reaches(scope: ProjectScope, projects: readonly string[] | undefined) {
  if (scope === null || projects === undefined) return true
  return projects.some((id) => scope.includes(id))
}

/** Routes one notification from Postgres to this process's streams. */
export function dispatch(notification: Notification, now = Date.now()) {
  if (notification.kind === "ping") return

  if (notification.kind === "activity") {
    deliverAdmins({ type: "activity" })
    return
  }

  if (notification.kind === "user") {
    const room = rooms().byUser.get(notification.userId)
    if (!room) return
    const { actorId, origin, topics } = notification
    deliver(
      room,
      changeEvents(
        (o) => ({ type: "change", room: "user", topics, at: now, origin: o }),
        actorId,
        origin
      )
    )
    return
  }

  if (notification.kind === "revoke-user") {
    const room = rooms().byUser.get(notification.userId)
    if (room) {
      const event: RoomEvent = { type: "revoked" }
      deliver(room, () => event)
    }
    return
  }

  // Any change in any workspace: the admin hears only that it happened and
  // refetches the counts.
  if (notification.kind === "change") deliverAdmins({ type: "activity" })

  const room = rooms().byWorkspace.get(notification.workspaceId)
  if (!room) return

  const only = notification.userId
  const projects =
    notification.kind === "change" ? notification.projects : undefined
  const wants = (e: Entry) =>
    (only === undefined || e.userId === only) &&
    reaches(e.projectScope, projects)

  if (notification.kind === "change") {
    const { actorId, origin, topics, targets } = notification
    deliver(
      room,
      changeEvents(
        (o) => ({
          type: "change",
          room: "workspace",
          topics,
          at: now,
          origin: o,
          targets,
        }),
        actorId,
        origin
      ),
      wants
    )
    return
  }

  const event: RoomEvent = { type: "revoked" }
  deliver(room, () => event, wants)
}

/** The LISTEN dropped and came back: whatever was said meanwhile is lost. */
export function resyncAll() {
  // Every stream is in its person's room, so this reaches each exactly once.
  const event: RoomEvent = { type: "resync" }
  for (const room of rooms().byUser.values()) deliver(room, () => event)
  deliverAdmins({ type: "resync" })
}
