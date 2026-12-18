import { Hono, type Context } from "hono"

import { requireSession, type SessionEnv } from "../http/session"
import { loadWorkspaceContext } from "../workspaces/context"
import { assertWorkspaceUnchanged } from "../workspaces/workspace-header"
import {
  isAtCapacity,
  isUserAtCapacity,
  subscribe,
  type RoomEvent,
} from "./rooms"
import { sseFrame, sseResponse } from "./sse"

function sameScope(a: readonly string[] | null, b: readonly string[] | null) {
  if (a === null || b === null) return a === b
  return a.length === b.length && a.every((id) => b.includes(id))
}

/**
 * `dispatch` hands every stream of an audience the same event object, so the
 * frame is encoded once per event, not once per stream.
 */
const frames = new WeakMap<RoomEvent, Uint8Array>()

function frameOf(event: RoomEvent) {
  let frame = frames.get(event)
  if (!frame) {
    frame =
      event.type === "change"
        ? sseFrame("change", {
            room: event.room,
            topics: event.topics,
            at: event.at,
            origin: event.origin ?? null,
            // Only workspace changes name records; omitted when unknown.
            ...(event.room === "workspace" && event.targets
              ? { targets: event.targets }
              : {}),
          })
        : sseFrame(event.type, { at: Date.now() })
    frames.set(event, frame)
  }
  return frame
}

/**
 * Refusing before the stream matters: an EventSource retries a stream that
 * closes but gives up on a non-200, so a full process sends the tab to
 * polling instead of into a connect-and-drop loop.
 */
function full(c: Context) {
  return c.json(
    { code: "REALTIME_FULL", message: "Too many open streams" },
    503,
    { "Retry-After": "30" }
  )
}

/**
 * `GET /api/realtime?workspace=<id>`: one stream per tab. It always joins the
 * caller's own user room (their inbox, workspaces, account) and, when
 * `workspace` is given, that workspace's room. EventSource cannot send
 * `x-workspace-id`, so the workspace rides in the query; it must equal the
 * session's active workspace and the caller must be a member of it (a stale
 * claim answers 409 WORKSPACE_CHANGED, a non-member 400 NO_ACTIVE_WORKSPACE).
 * Nobody can name another person's user room: it is always the session's.
 *
 * Frames: `ready`, `change` (with `room`: `workspace` or `user`; a workspace
 * one may carry `targets`, the ids of the records it touched), `resync`,
 * `revoked`, plus `ping` every 25 s and `max-age` right before the 15-minute
 * close (both with `{}` data), which a client uses to tell a live stream from
 * a dead one.
 */
export const realtimeRoutes = new Hono<SessionEnv>()
  // Cheapest refusal first: no session or membership query for a full process.
  .use(async (c, next) => (isAtCapacity() ? full(c) : next()))
  .use(requireSession)
  .get("/", async (c) => {
    const userId = c.var.user.id
    if (isUserAtCapacity(userId)) return full(c)

    const claimed = c.req.query("workspace")?.trim() || null
    if (claimed) {
      assertWorkspaceUnchanged(claimed, c.var.session.activeOrganizationId)
    }

    // Membership is checked before anything opens: only members of the
    // workspace hear its room.
    const workspace = claimed
      ? await loadWorkspaceContext(userId, claimed)
      : null
    const workspaceId = workspace?.organizationId ?? null

    return sseResponse(c, ({ send, close }) => {
      const release = subscribe(
        userId,
        workspaceId,
        (event) => {
          send(frameOf(event))
          if (event.type === "revoked") close()
        },
        workspace?.projectScope ?? null
      )
      // The scope was read before the stream joined: a save in between
      // published its "revoked" to nobody. Read again now that we listen; a
      // save from here on reaches us as an event.
      if (release && workspace) {
        void loadWorkspaceContext(userId, workspace.organizationId)
          .then((fresh) => {
            if (!sameScope(fresh.projectScope, workspace.projectScope)) {
              send(frameOf({ type: "revoked" }))
              close()
            }
          })
          .catch(() => {
            // Membership gone or the read failed: end it, the client reconnects.
            close()
          })
      }
      return release
    })
  })
