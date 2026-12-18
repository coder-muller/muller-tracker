import { Hono } from "hono"
import { z } from "zod"

import { actorOf } from "../audit/record"
import { ApiError } from "../http/errors"
import { jsonBody } from "../http/validate"
import { publishFromRequest } from "../realtime/publish"
import type { WorkspaceEnv } from "../workspaces/context"
import { canGrant, MARK_PALETTES } from "../workspaces/shared"
import {
  createAgentKey,
  listAgentKeys,
  revokeAgentKey,
  updateAgentKey,
} from "./agent-keys"
import { AGENT_ICONS, AGENT_KEY_NAME_MAX, AGENT_KEY_NAME_MIN } from "./shared"

const name = z.string().trim().min(AGENT_KEY_NAME_MIN).max(AGENT_KEY_NAME_MAX)

/** How the agent looks wherever it acts: one of the workspace palettes and an icon. */
const avatar = z.strictObject({
  palette: z.enum(MARK_PALETTES),
  icon: z.enum(AGENT_ICONS),
})

const createBody = z.strictObject({
  name,
  /** Defaults to a palette picked from the name and the initials. */
  avatar: avatar.optional(),
})

const updateBody = z
  .strictObject({ name: name.optional(), avatar: avatar.optional() })
  .refine((body) => body.name !== undefined || body.avatar !== undefined, {
    message: "Send a name, an avatar or both",
  })

/**
 * Agent keys of the signed-in workspace (Settings > Agentes). Any member makes
 * keys for themselves (they let an agent do what a member does to tasks, and
 * nothing else); a key is bound to this workspace and its name is the agent's
 * name in the history. The plain key is in the create response only.
 */
export const agentsRoutes = new Hono<WorkspaceEnv>()
  .get("/keys", async (c) => {
    const keys = await listAgentKeys(
      c.var.workspace.organizationId,
      c.var.user.id
    )
    return c.json({ keys })
  })

  .post("/keys", jsonBody(createBody), async (c) => {
    const workspace = c.var.workspace
    const { organizationId } = workspace
    if (!canGrant(workspace.permissions, { agent: ["create"] })) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "You are not allowed to create agent keys in this workspace"
      )
    }
    const key = await createAgentKey({
      workspaceId: organizationId,
      user: actorOf(c),
      name: c.req.valid("json").name,
      avatar: c.req.valid("json").avatar,
    })
    void publishFromRequest(c, organizationId, ["audit"])
    return c.json({ key }, 201)
  })

  // The person who made a key renames it or changes how it looks.
  .patch("/keys/:id", jsonBody(updateBody), async (c) => {
    const { organizationId } = c.var.workspace
    const body = c.req.valid("json")
    const key = await updateAgentKey({
      workspaceId: organizationId,
      keyId: c.req.param("id"),
      actor: actorOf(c),
      name: body.name,
      avatar: body.avatar,
    })
    void publishFromRequest(c, organizationId, ["audit"])
    return c.json({ key })
  })

  .delete("/keys/:id", async (c) => {
    const workspace = c.var.workspace
    await revokeAgentKey({
      workspaceId: workspace.organizationId,
      keyId: c.req.param("id"),
      actor: actorOf(c),
      isWorkspaceOwner: workspace.isOwner,
    })
    void publishFromRequest(c, workspace.organizationId, ["audit"])
    return c.json({ revoked: true })
  })
