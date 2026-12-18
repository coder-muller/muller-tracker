import { describe, expect, test } from "bun:test"

import { nextReviewTask } from "@/lib/tasks/next-review"
import type { Project, TaskRow } from "@/lib/tasks/shared"

function row(
  id: string,
  projectId: string,
  status: TaskRow["status"]
): TaskRow {
  return {
    id,
    projectId,
    number: Number(id.slice(1)),
    title: id,
    status,
    priority: "none",
    imageCount: 0,
    prUrl: null,
    working: false,
    claimedByName: null,
    claimedByAvatar: null,
    claimedAt: null,
    lastSignalAt: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  }
}

const project = (id: string): Project => ({
  id,
  key: id.toUpperCase(),
  name: id,
  mark: { shape: "anel", palette: "espectro" },
  logo: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  archivedAt: null,
})

const projects = [project("p1"), project("p2")]

describe("nextReviewTask", () => {
  // The list shows the newest first: t4, t3, t2 (a larger id is newer).
  const rows = [
    row("t2", "p1", "review"),
    row("t3", "p1", "review"),
    row("t4", "p1", "review"),
    row("t5", "p1", "todo"),
    row("t6", "p2", "review"),
  ]

  test("takes the one right below it in the list", () => {
    expect(nextReviewTask(rows, projects, "p1", "t4")?.id).toBe("t3")
    expect(nextReviewTask(rows, projects, "p1", "t3")?.id).toBe("t2")
  })

  test("wraps to the top from the last one", () => {
    expect(nextReviewTask(rows, projects, "p1", "t2")?.id).toBe("t4")
  })

  test("stays in the same project and skips other statuses", () => {
    const next = nextReviewTask(rows, projects, "p2", "t6")
    expect(next).toBeNull()
    expect(nextReviewTask(rows, projects, "p1", "t4")?.projectId).toBe("p1")
  })

  test("is null when it was the only one waiting", () => {
    const only = [row("t2", "p1", "review"), row("t3", "p1", "todo")]
    expect(nextReviewTask(only, projects, "p1", "t2")).toBeNull()
  })

  test("still finds the next when the task already left the section", () => {
    const moved = rows.map((item) =>
      item.id === "t3" ? row("t3", "p1", "approved") : item
    )
    expect(nextReviewTask(moved, projects, "p1", "t3")?.id).toBe("t4")
  })

  test("is null with no tasks in review", () => {
    expect(nextReviewTask([], projects, "p1", "t1")).toBeNull()
  })
})
