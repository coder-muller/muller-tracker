import type { Project, TaskRow } from "@/lib/tasks/shared"
import { buildList } from "@/lib/tasks/view"

/**
 * Where the detail goes after a task leaves "Para revisar": the next one of
 * the same project, in the order the list shows that section (newest first).
 * From the last one it wraps to the top, so a person working down the list
 * never lands on nothing while something still waits. Null when the task was
 * the only one left.
 */
export function nextReviewTask(
  rows: readonly TaskRow[],
  projects: readonly Project[],
  projectId: string,
  currentId: string
): TaskRow | null {
  const waiting = buildList(
    rows,
    projects,
    { kind: "project", projectId },
    { statuses: ["review"], priorities: [], query: null }
  ).rows
  const at = waiting.findIndex((row) => row.id === currentId)
  const others = waiting.filter((row) => row.id !== currentId)
  if (others.length === 0) return null
  return waiting[at + 1] ?? others[0] ?? null
}
