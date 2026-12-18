import { eq } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import { actorOf, recordAudit } from "../audit/record"
import { getDb } from "../db"
import { githubInstallations, workspaces } from "../db/schema"
import { ApiError } from "../http/errors"
import { jsonBody } from "../http/validate"
import {
  requirePermission,
  type WorkspaceContext,
  type WorkspaceEnv,
} from "../workspaces/context"
import { canGrant, type PermissionMap } from "../workspaces/shared"
import { loadApp } from "./app-store"
import { signState } from "./crypto"
import { githubWebUrl } from "./http"
import { readInstallation, type WorkspaceInstallation } from "./installation"
import { startBody } from "./routes-support"
import {
  DEFAULT_MERGE_METHOD,
  MERGE_METHODS,
  type WorkspaceGithub,
} from "./shared"

const MANAGE: PermissionMap = { organization: ["update"] }

const settingsBody = z.strictObject({ mergeMethod: z.enum(MERGE_METHODS) })

function manageUrlOf(installation: WorkspaceInstallation) {
  const web = githubWebUrl()
  return installation.accountType === "Organization"
    ? `${web}/organizations/${installation.accountLogin}/settings/installations/${installation.installationId}`
    : `${web}/settings/installations/${installation.installationId}`
}

async function installUrlFor(
  slug: string,
  userId: string,
  organizationId: string,
  returnTo?: string
) {
  const state = await signState({
    purpose: "install",
    userId,
    organizationId,
    returnTo,
  })
  return `${githubWebUrl()}/apps/${encodeURIComponent(slug)}/installations/new?state=${encodeURIComponent(state)}`
}

async function stateFor(
  workspace: WorkspaceContext,
  userId: string
): Promise<WorkspaceGithub> {
  const [app, installation] = await Promise.all([
    loadApp(),
    readInstallation(workspace.organizationId),
  ])
  const canManage = canGrant(workspace.permissions, MANAGE)
  return {
    appConfigured: app !== null,
    installed: installation !== null,
    installation: installation
      ? {
          accountLogin: installation.accountLogin,
          accountType: installation.accountType,
          repositorySelection: installation.repositorySelection,
          manageUrl: manageUrlOf(installation),
        }
      : null,
    mergeMethod: installation?.mergeMethod ?? DEFAULT_MERGE_METHOD,
    canManage,
    installUrl:
      app && canManage && !installation
        ? await installUrlFor(app.slug, userId, workspace.organizationId)
        : null,
  }
}

async function auditSetting(
  c: { var: WorkspaceEnv["Variables"] },
  note: string
) {
  const [workspace] = await getDb()
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, c.var.workspace.organizationId))
    .limit(1)
  if (!workspace) return
  await recordAudit(getDb(), {
    organizationId: workspace.id,
    actor: actorOf(c),
    action: "workspace.update",
    target: { id: workspace.id, label: workspace.name },
    details: { note },
  })
}

/** The workspace's GitHub installation (mounted under /api/workspaces/github, after the workspace is resolved). */
export const githubWorkspaceRoutes = new Hono<WorkspaceEnv>()
  .get("/", async (c) => {
    return c.json(await stateFor(c.var.workspace, c.var.user.id))
  })

  // The web sends the browser to `url`; GitHub returns it to /api/github/install/callback.
  .post("/install", jsonBody(startBody), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, MANAGE)
    const app = await loadApp()
    if (!app) {
      throw new ApiError(
        409,
        "APP_NOT_CONFIGURED",
        "The GitHub App is not set up"
      )
    }
    return c.json({
      url: await installUrlFor(
        app.slug,
        c.var.user.id,
        workspace.organizationId,
        c.req.valid("json").returnTo
      ),
    })
  })

  .patch("/", jsonBody(settingsBody), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, MANAGE)
    const { mergeMethod } = c.req.valid("json")
    const current = await readInstallation(workspace.organizationId)
    if (!current) {
      throw new ApiError(
        409,
        "NOT_INSTALLED",
        "The GitHub App is not installed here"
      )
    }
    if (current.mergeMethod !== mergeMethod) {
      await getDb()
        .update(githubInstallations)
        .set({ mergeMethod, updatedAt: new Date() })
        .where(eq(githubInstallations.organizationId, workspace.organizationId))
      await auditSetting(
        c,
        `Método de merge do GitHub: ${current.mergeMethod} → ${mergeMethod}`
      )
    }
    return c.json(await stateFor(workspace, c.var.user.id))
  })

  .delete("/", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, MANAGE)
    const removed = await getDb()
      .delete(githubInstallations)
      .where(eq(githubInstallations.organizationId, workspace.organizationId))
      .returning({ login: githubInstallations.accountLogin })
    const [first] = removed
    if (first) {
      await auditSetting(c, `GitHub desvinculado do workspace (${first.login})`)
    }
    return c.json({ unlinked: removed.length > 0 })
  })
