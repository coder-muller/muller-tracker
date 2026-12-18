import { publishChange, publishFromRequest } from "../realtime/publish"

type Request = Parameters<typeof publishFromRequest>[0]

/**
 * Tells the workspace's streams that tasks changed. Every write names the
 * tasks it touched (`targets`), so a client refetches only those and their
 * rows. Writes that move a task between statuses (or add and remove one)
 * also tell the `projects` topic, because the rail's counts come from there.
 * Best effort and never rejects, like every publish.
 */
export function announceTasks(
  c: Request,
  organizationId: string,
  /** The projects of those tasks: only people who see one of them hear it. */
  projectIds: readonly string[],
  taskIds: readonly string[],
  options: { counts?: boolean; audit?: boolean } = {}
) {
  void publishFromRequest(
    c,
    organizationId,
    ["tasks"],
    "workspace",
    taskIds,
    projectIds
  )
  if (options.counts) {
    void publishFromRequest(
      c,
      organizationId,
      ["projects"],
      "workspace",
      undefined,
      projectIds
    )
  }
  // Only writes that left an audit entry: a comment or a heartbeat did not.
  if (options.audit) void publishFromRequest(c, organizationId, ["audit"])
}

/** The same, for writes with no browser request behind them (MCP, the sweep). */
export function announceTasksFromAgent(
  organizationId: string,
  projectIds: readonly string[],
  taskIds: readonly string[],
  options: { counts?: boolean; audit?: boolean } = {}
) {
  void publishChange({
    workspaceId: organizationId,
    topics: ["tasks"],
    targets: taskIds,
    projectIds,
  })
  if (options.counts) {
    void publishChange({
      workspaceId: organizationId,
      topics: ["projects"],
      projectIds,
    })
  }
  if (options.audit) {
    void publishChange({ workspaceId: organizationId, topics: ["audit"] })
  }
}
