import { describe, expect, test } from "bun:test"
import { Hono } from "hono"

import { handleError } from "../http/errors"
import type { WorkspaceContext, WorkspaceEnv } from "../workspaces/context"
import type { PermissionMap } from "../workspaces/shared"
import { projectsRoutes } from "./projects-routes"
import { tasksRoutes } from "./routes"

function appFor(permissions: PermissionMap) {
  const app = new Hono<WorkspaceEnv>()
  app.onError(handleError)
  app.use(async (c, next) => {
    const workspace: WorkspaceContext = {
      organizationId: "workspace-1",
      memberId: "member-1",
      isOwner: false,
      permissions,
      projectScope: null,
    }
    c.set("workspace", workspace)
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the id and name are read before the permission check fails
    c.set("user", { id: "u1", name: "U" } as never)
    await next()
  })
  app.route("/projects", projectsRoutes)
  app.route("/tasks", tasksRoutes)
  return app
}

function send(
  app: ReturnType<typeof appFor>,
  method: string,
  path: string,
  body?: unknown
) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

describe("project and task access", () => {
  const basic = appFor({})

  test("managing projects needs project access", async () => {
    const create = await send(basic, "POST", "/projects", { name: "Novo" })
    expect(create.status).toBe(403)
    const update = await send(basic, "PATCH", "/projects/p1", { name: "Novo" })
    expect(update.status).toBe(403)
    const archive = await send(basic, "DELETE", "/projects/p1")
    expect(archive.status).toBe(403)
    const logo = await send(basic, "PUT", "/projects/p1/logo", { key: "x" })
    expect(logo.status).toBe(403)
  })

  test("each project action is its own permission", async () => {
    const updater = appFor({ project: ["update"] })
    expect(
      (await send(updater, "POST", "/projects", { name: "Novo" })).status
    ).toBe(403)
    expect((await send(updater, "DELETE", "/projects/p1")).status).toBe(403)
  })

  test("deleting a task needs task.delete", async () => {
    const res = await send(basic, "DELETE", "/tasks/CAL-1")
    expect(res.status).toBe(403)
  })
})
