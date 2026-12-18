import { Hono } from "hono"
import { z } from "zod"

import { getDb } from "../db"
import { queryParams } from "../http/validate"
import { requirePermission, type WorkspaceEnv } from "../workspaces/context"
import { ApiError } from "../http/errors"
import { getAuditSnapshot, listAudit, listAuditAgents } from "./list"
import {
  AUDIT_DOMAINS,
  AUDIT_PAGE_MAX,
  AUDIT_RISKS,
  type AuditAgent,
  type AuditPage,
  type AuditSnapshot,
} from "./shared"

const listQuery = z.object({
  risk: z.enum(AUDIT_RISKS).optional(),
  domain: z.enum(AUDIT_DOMAINS).optional(),
  actorId: z.string().min(1).max(100).optional(),
  agentId: z.string().min(1).max(100).optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(AUDIT_PAGE_MAX).optional(),
})

export const auditRoutes = new Hono<WorkspaceEnv>()
  .get("/", queryParams(listQuery), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { audit: ["read"] })

    const db = getDb()
    const page: AuditPage = await listAudit(
      db,
      workspace.organizationId,
      workspace.projectScope,
      c.req.valid("query")
    )
    return c.json(page)
  })
  .get("/agents", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { audit: ["read"] })
    const agents: AuditAgent[] = await listAuditAgents(
      getDb(),
      workspace.organizationId
    )
    return c.json({ agents })
  })
  .get("/:entryId/snapshot", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { audit: ["read"] })

    const entryId = c.req.param("entryId")
    // Ids are UUIDs: anything longer cannot be an entry.
    if (entryId.length > 100) {
      throw new ApiError(404, "NOT_FOUND", "Entry not found")
    }
    const db = getDb()
    const snapshot = await getAuditSnapshot(
      db,
      workspace.organizationId,
      workspace.projectScope,
      entryId
    )
    if (!snapshot) throw new ApiError(404, "NOT_FOUND", "Entry not found")
    return c.json(snapshot satisfies AuditSnapshot)
  })
