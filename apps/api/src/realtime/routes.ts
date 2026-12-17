import { Hono } from "hono"

import { ApiError } from "../http/errors"
import type { WorkspaceEnv } from "../workspaces/context"
import { assertWorkspaceUnchanged } from "../workspaces/workspace-header"
import {
  isAtCapacity,
  isUserAtCapacity,
  subscribe,
  type RoomEvent,
} from "./rooms"
import { sseFrame, sseResponse } from "./sse"

function frameOf(event: RoomEvent) {
  if (event.type === "change") {
    return sseFrame("change", {
      topics: event.topics,
      at: event.at,
      origin: event.origin ?? null,
    })
  }
  return sseFrame(event.type, { at: Date.now() })
}

/**
 * `GET /api/workspaces/realtime?workspace=<id>`, mounted under the workspaces
 * chain (session, same workspace, membership). EventSource cannot send
 * `x-workspace-id`, so the workspace rides in the query and must equal the
 * session's active workspace.
 *
 * Frames: `ready`, `change`, `resync`, `revoked`, plus `ping` every 25 s and
 * `max-age` right before the 15-minute close (both with `{}` data), which a
 * client uses to tell a live stream from a dead one.
 */
export const realtimeRoutes = new Hono<WorkspaceEnv>().get("/", (c) => {
  const claimed = c.req.query("workspace")
  if (!claimed) {
    throw new ApiError(400, "INVALID_INPUT", "The workspace query is required")
  }
  assertWorkspaceUnchanged(claimed, c.var.session.activeOrganizationId)

  // Refusing before the stream matters: an EventSource retries a stream that
  // closes but gives up on a non-200, so a full process sends the tab to
  // polling instead of into a connect-and-drop loop.
  const userId = c.var.user.id
  if (isAtCapacity() || isUserAtCapacity(userId)) {
    return c.json(
      { code: "REALTIME_FULL", message: "Too many open streams" },
      503,
      { "Retry-After": "30" }
    )
  }

  const { organizationId } = c.var.workspace
  return sseResponse(c, ({ send, close }) =>
    subscribe(organizationId, userId, (event) => {
      send(frameOf(event))
      if (event.type === "revoked") close()
    })
  )
})
