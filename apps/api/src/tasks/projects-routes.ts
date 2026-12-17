import { and, asc, eq, isNull } from "drizzle-orm"
import { Hono } from "hono"
import { z } from "zod"

import {
  actorOf,
  recordAudit,
  snapshotDelta,
  snapshotOf,
  workspaceUpdateChanges,
} from "../audit/record"
import { getDb } from "../db"
import { projects } from "../db/schema"
import { ApiError } from "../http/errors"
import { jsonBody } from "../http/validate"
import { finalizeBody, uploadUrlBody } from "../images/schema"
import {
  createUploadUrl,
  finalizeUpload,
  replaceValue,
  type ImageStore,
} from "../images/service"
import { publishFromRequest } from "../realtime/publish"
import { requirePermission, type WorkspaceEnv } from "../workspaces/context"
import {
  defaultMarkFor,
  MARK_PALETTES,
  MARK_SHAPES,
  markOf,
  type WorkspaceMark,
} from "../workspaces/shared"
import { newId } from "./ids"
import { countsByProject, emptyCounts, iso } from "./queries"
import {
  isProjectKey,
  PROJECT_KEY_MAX,
  PROJECT_KEY_MIN,
  PROJECT_NAME_MAX,
  suggestProjectKey,
  type WireProject,
} from "./shared"

const markBody = z.strictObject({
  shape: z.enum(MARK_SHAPES),
  palette: z.enum(MARK_PALETTES),
})

const nameField = z.string().trim().min(1).max(PROJECT_NAME_MAX)

const createBody = z.strictObject({
  name: nameField,
  /** Letters only; cleaned up (case, accents) and checked here. */
  key: z.string().trim().min(PROJECT_KEY_MIN).max(40).optional(),
  mark: markBody.optional(),
})

const updateBody = z.strictObject({
  name: nameField.optional(),
  mark: markBody.optional(),
})

const projectColumns = {
  id: projects.id,
  key: projects.key,
  name: projects.name,
  markShape: projects.markShape,
  markPalette: projects.markPalette,
  logo: projects.logo,
  createdAt: iso(projects.createdAt),
  archivedAt: iso(projects.archivedAt),
}

type ProjectRow = {
  id: string
  key: string
  name: string
  markShape: WorkspaceMark["shape"]
  markPalette: WorkspaceMark["palette"]
  logo: string | null
  createdAt: string
  archivedAt: string | null
}

function toWire(row: ProjectRow, counts = emptyCounts()): WireProject {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    mark: markOf(row),
    logo: row.logo,
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
    counts,
  }
}

function isUniqueViolation(error: unknown): boolean {
  const cause: unknown =
    error && typeof error === "object" && "cause" in error ? error.cause : error
  return (
    cause !== null &&
    typeof cause === "object" &&
    "code" in cause &&
    cause.code === "23505"
  )
}

function keyTaken() {
  return new ApiError(
    409,
    "PROJECT_KEY_TAKEN",
    "Another project in this workspace already uses that key"
  )
}

async function loadProject(organizationId: string, id: string) {
  const [row] = await getDb()
    .select(projectColumns)
    .from(projects)
    .where(
      and(eq(projects.id, id), eq(projects.organizationId, organizationId))
    )
    .limit(1)
  if (!row) throw new ApiError(404, "NOT_FOUND", "Project not found")
  return row
}

/** What the audit log keeps of a project (never a signed URL, only paths). */
function auditView(row: ProjectRow) {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    mark: { shape: row.markShape, palette: row.markPalette },
    logo: row.logo,
  }
}

const announce = (
  c: Parameters<typeof publishFromRequest>[0],
  organizationId: string
) => void publishFromRequest(c, organizationId, ["projects", "audit"])

/** The logo of a project: its row is locked while it changes, so audit entries chain. */
function logoStore(
  organizationId: string,
  projectId: string,
  actor: ReturnType<typeof actorOf>
): ImageStore {
  return {
    slot: "project",
    ownerId: organizationId,
    write: (value) =>
      getDb().transaction(async (tx) => {
        const [current] = await tx
          .select(projectColumns)
          .from(projects)
          .where(
            and(
              eq(projects.id, projectId),
              eq(projects.organizationId, organizationId)
            )
          )
          .for("update")
        if (!current) throw new ApiError(404, "NOT_FOUND", "Project not found")
        await tx
          .update(projects)
          .set({ logo: value, updatedAt: new Date() })
          .where(eq(projects.id, projectId))
        const changes = workspaceUpdateChanges(
          { ...current, logo: current.logo },
          { logo: value }
        )
        if (changes.length > 0) {
          await recordAudit(tx, {
            organizationId,
            actor,
            action: "project.update",
            target: { id: projectId, label: current.name },
            details: { changes },
          })
        }
        return current.logo
      }),
  }
}

export const projectsRoutes = new Hono<WorkspaceEnv>()
  .get("/", async (c) => {
    const { organizationId } = c.var.workspace
    const db = getDb()
    const [rows, counts] = await Promise.all([
      db
        .select(projectColumns)
        .from(projects)
        .where(
          and(
            eq(projects.organizationId, organizationId),
            isNull(projects.archivedAt)
          )
        )
        .orderBy(asc(projects.createdAt), asc(projects.id)),
      countsByProject(db, organizationId),
    ])
    return c.json({
      projects: rows.map((row) => toWire(row, counts.get(row.id))),
    })
  })

  // The key a project of this name would get, free in this workspace.
  .get("/suggest-key", async (c) => {
    const { organizationId } = c.var.workspace
    const name = c.req.query("name") ?? ""
    const taken = await getDb()
      .select({ key: projects.key })
      .from(projects)
      .where(eq(projects.organizationId, organizationId))
    return c.json({
      key: suggestProjectKey(
        name.slice(0, 200),
        taken.map((row) => row.key)
      ),
    })
  })

  .post("/", jsonBody(createBody), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { project: ["create"] })
    const { organizationId } = workspace
    const body = c.req.valid("json")
    const db = getDb()

    let key: string
    if (body.key !== undefined) {
      key = body.key.toUpperCase()
      if (!isProjectKey(key)) {
        throw new ApiError(
          400,
          "INVALID_PROJECT_KEY",
          `The key needs ${PROJECT_KEY_MIN} to ${PROJECT_KEY_MAX} letters, A to Z`
        )
      }
    } else {
      const taken = await db
        .select({ key: projects.key })
        .from(projects)
        .where(eq(projects.organizationId, organizationId))
      key = suggestProjectKey(
        body.name,
        taken.map((row) => row.key)
      )
      if (!isProjectKey(key)) {
        throw new ApiError(
          400,
          "INVALID_PROJECT_KEY",
          "Pick a key of 2 to 5 letters for this project"
        )
      }
    }

    const mark = body.mark ?? defaultMarkFor(body.name)
    const id = newId()
    try {
      await db.transaction(async (tx) => {
        await tx.insert(projects).values({
          id,
          organizationId,
          key,
          name: body.name,
          markShape: mark.shape,
          markPalette: mark.palette,
        })
        await recordAudit(tx, {
          organizationId,
          actor: actorOf(c),
          action: "project.create",
          target: { id, label: body.name },
          details: { note: key },
          snapshot: {
            after: snapshotOf({
              id,
              key,
              name: body.name,
              mark: { shape: mark.shape, palette: mark.palette },
            }),
          },
        })
      })
    } catch (error) {
      if (isUniqueViolation(error)) throw keyTaken()
      throw error
    }
    announce(c, organizationId)
    return c.json(
      { project: toWire(await loadProject(organizationId, id)) },
      201
    )
  })

  .patch("/:id", jsonBody(updateBody), async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { project: ["update"] })
    const { organizationId } = workspace
    const id = c.req.param("id")
    const body = c.req.valid("json")
    const actor = actorOf(c)

    await getDb().transaction(async (tx) => {
      const [current] = await tx
        .select(projectColumns)
        .from(projects)
        .where(
          and(eq(projects.id, id), eq(projects.organizationId, organizationId))
        )
        .for("update")
      if (!current) throw new ApiError(404, "NOT_FOUND", "Project not found")
      if (current.archivedAt) {
        throw new ApiError(409, "PROJECT_ARCHIVED", "The project is archived")
      }

      const changes = workspaceUpdateChanges(current, {
        name: body.name,
        markShape: body.mark?.shape,
        markPalette: body.mark?.palette,
      })
      if (changes.length === 0) return
      await tx
        .update(projects)
        .set({
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.mark
            ? { markShape: body.mark.shape, markPalette: body.mark.palette }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(projects.id, id))
      const next = {
        ...current,
        name: body.name ?? current.name,
        markShape: body.mark?.shape ?? current.markShape,
        markPalette: body.mark?.palette ?? current.markPalette,
      }
      await recordAudit(tx, {
        organizationId,
        actor,
        action: "project.update",
        target: { id, label: next.name },
        details: { changes },
        snapshot: snapshotDelta(auditView(current), auditView(next)),
      })
    })
    announce(c, organizationId)
    return c.json({ project: toWire(await loadProject(organizationId, id)) })
  })

  // Archiving hides the project; its tasks and their codes stay.
  .delete("/:id", async (c) => {
    const workspace = c.var.workspace
    requirePermission(workspace, { project: ["archive"] })
    const { organizationId } = workspace
    const id = c.req.param("id")
    await getDb().transaction(async (tx) => {
      const [archived] = await tx
        .update(projects)
        .set({ archivedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(projects.id, id),
            eq(projects.organizationId, organizationId),
            isNull(projects.archivedAt)
          )
        )
        .returning(projectColumns)
      if (!archived) {
        throw new ApiError(404, "NOT_FOUND", "Project not found")
      }
      await recordAudit(tx, {
        organizationId,
        actor: actorOf(c),
        action: "project.archive",
        target: { id, label: archived.name },
        details: { note: archived.key },
        snapshot: { before: snapshotOf(auditView(archived)) },
      })
    })
    announce(c, organizationId)
    return c.json({ archived: true })
  })

  .post("/:id/logo/upload-url", jsonBody(uploadUrlBody), async (c) => {
    requirePermission(c.var.workspace, { project: ["update"] })
    const { organizationId } = c.var.workspace
    await loadProject(organizationId, c.req.param("id"))
    const { contentType, size } = c.req.valid("json")
    return c.json(
      await createUploadUrl({
        userId: c.var.user.id,
        slot: "project",
        ownerId: organizationId,
        contentType,
        size,
      })
    )
  })

  .put("/:id/logo", jsonBody(finalizeBody), async (c) => {
    requirePermission(c.var.workspace, { project: ["update"] })
    const { organizationId } = c.var.workspace
    const id = c.req.param("id")
    const { key } = c.req.valid("json")
    const { image, previousKey } = await finalizeUpload(
      logoStore(organizationId, id, actorOf(c)),
      key
    )
    announce(c, organizationId)
    return c.json({ logo: image, previousKey })
  })

  .delete("/:id/logo", async (c) => {
    requirePermission(c.var.workspace, { project: ["update"] })
    const { organizationId } = c.var.workspace
    const { previousKey } = await replaceValue(
      logoStore(organizationId, c.req.param("id"), actorOf(c)),
      null
    )
    announce(c, organizationId)
    return c.json({ logo: null, previousKey })
  })
