import { Hono } from "hono"
import { z } from "zod"

import { actorOf } from "../audit/record"
import { jsonBody } from "../http/validate"
import { publishFromRequest } from "../realtime/publish"
import type { WorkspaceEnv } from "../workspaces/context"
import { createAgentKey, listAgentKeys, revokeAgentKey } from "./agent-keys"
import { AGENT_KEY_NAME_MAX, AGENT_KEY_NAME_MIN } from "./agent-keys-shared"

const createBody = z.strictObject({
  name: z.string().trim().min(AGENT_KEY_NAME_MIN).max(AGENT_KEY_NAME_MAX),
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
    const { organizationId } = c.var.workspace
    const key = await createAgentKey({
      workspaceId: organizationId,
      user: actorOf(c),
      name: c.req.valid("json").name,
    })
    void publishFromRequest(c, organizationId, ["audit"])
    return c.json({ key }, 201)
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
