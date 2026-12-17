import { isRecord } from "@/lib/is-record"
import { createStore, readJson, useStore, writeJson } from "@/lib/tasks/store"

/** The project key of the last project opened: `/inbox` goes back to it. */
const LAST_PROJECT_KEY = "mt:last-project"

export function getLastProjectKey(workspaceId: string | null): string | null {
  const value = readJson(LAST_PROJECT_KEY)
  if (!isRecord(value) || !workspaceId) return null
  const key = value[workspaceId]
  return typeof key === "string" ? key : null
}

export function setLastProjectKey(workspaceId: string | null, key: string) {
  if (!workspaceId) return
  const value = readJson(LAST_PROJECT_KEY)
  const current = isRecord(value) ? value : {}
  writeJson(LAST_PROJECT_KEY, { ...current, [workspaceId]: key })
}

/**
 * The newest history entry of each task the person has seen. Only entries that
 * arrive after the first look show the "unseen" dot: a task never opened has
 * nothing new to announce.
 */
const SEEN_KEY = "mt:seen-events"
const SEEN_MAX = 300

function readSeen(): Record<string, string> {
  const value = readJson(SEEN_KEY)
  if (!isRecord(value)) return {}
  const seen: Record<string, string> = {}
  for (const [id, event] of Object.entries(value)) {
    if (typeof event === "string") seen[id] = event
  }
  return seen
}

const seenStore = createStore<Record<string, string>>(readSeen())

export function useSeenEvent(taskId: string | null): string | undefined {
  const seen = useStore(seenStore)
  return taskId ? seen[taskId] : undefined
}

/** Marks everything up to `eventId` as seen (never moves backwards). */
export function markSeen(taskId: string, eventId: string) {
  const current = seenStore.get()
  const known = current[taskId]
  if (known !== undefined && known >= eventId) return
  const entries = Object.entries({ ...current, [taskId]: eventId })
  const next = Object.fromEntries(entries.slice(-SEEN_MAX))
  seenStore.set(next)
  writeJson(SEEN_KEY, next)
}

/**
 * Whether the history column is open. The layout remembers its width (and so
 * whether it was dragged shut); this follows it, never the other way round.
 */
const historyStore = createStore<boolean>(false)

export function useHistoryOpen() {
  return useStore(historyStore)
}

export function setHistoryOpen(
  open: boolean | ((current: boolean) => boolean)
) {
  historyStore.set(open)
}
