import { describe, expect, test } from "bun:test"
import { Hono } from "hono"

import { photoRoutes } from "../account/photo-routes"
import { logoRoutes } from "../workspaces/logo-routes"
import type { WorkspaceContext, WorkspaceEnv } from "../workspaces/context"
import type { PermissionMap } from "../workspaces/shared"
import { handleError } from "../http/errors"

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
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the id and name are read before validation fails
    c.set("user", { id: "u1", name: "U" } as never)
    await next()
  })
  app.route("/logo", logoRoutes)
  app.route("/photo", photoRoutes)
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

describe("logo routes need permission to edit the workspace", () => {
  const app = appFor({})

  test.each([
    ["POST", "/logo/upload-url", { contentType: "image/webp", size: 10 }],
    ["PUT", "/logo", { source: "upload", key: "tmp/x" }],
    ["DELETE", "/logo", undefined],
  ] as const)("%s %s answers 403", async (method, path, body) => {
    const response = await send(app, method, path, body)
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: "FORBIDDEN" })
  })
})

describe("body validation answers before storage is touched", () => {
  const app = appFor({ organization: ["update"] })

  test.each([
    ["/logo/upload-url", { contentType: "image/png", size: 10 }, "IMAGE_TYPE"],
    ["/photo/upload-url", { contentType: "image/gif", size: 10 }, "IMAGE_TYPE"],
    [
      "/logo/upload-url",
      { contentType: "image/webp", size: 2 * 1024 * 1024 },
      "IMAGE_TOO_LARGE",
    ],
    [
      "/photo/upload-url",
      { contentType: "image/webp", size: 0 },
      "INVALID_INPUT",
    ],
  ])("POST %s %j is %s", async (path, body, code) => {
    const response = await send(app, "POST", path, body)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code })
  })

  test.each([
    { source: "dice", seed: "../etc" },
    { source: "dice", seed: "ABCDEFGH" },
    { source: "dice", seed: "abc" },
    { source: "url", seed: "abcdefgh" },
    { source: "upload" },
    { source: "upload", key: "x", extra: 1 },
  ])("PUT /logo rejects %j", async (body) => {
    const response = await send(app, "PUT", "/logo", body)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT" })
  })
})
