import { describe, expect, test } from "bun:test"
import { Hono } from "hono"

import { ApiError, handleError } from "../http/errors"
import {
  assertWorkspaceUnchanged,
  requireSameWorkspace,
  WORKSPACE_ID_HEADER,
} from "./workspace-header"

function changeOf(claimed: string | null | undefined, active: string | null) {
  try {
    assertWorkspaceUnchanged(claimed, active)
    return null
  } catch (error) {
    if (error instanceof ApiError) {
      return { status: error.status, code: error.code }
    }
    throw error
  }
}

describe("assertWorkspaceUnchanged", () => {
  test("passes without the header or when it matches", () => {
    expect(changeOf(undefined, "workspace-1")).toBeNull()
    expect(changeOf(null, null)).toBeNull()
    expect(changeOf("", "workspace-1")).toBeNull()
    expect(changeOf("workspace-1", "workspace-1")).toBeNull()
    expect(changeOf(" workspace-1 ", "workspace-1")).toBeNull()
  })

  test("answers 409 WORKSPACE_CHANGED when the session moved on", () => {
    expect(changeOf("workspace-1", "workspace-2")).toEqual({
      status: 409,
      code: "WORKSPACE_CHANGED",
    })
    // The session lost its workspace (removed, deleted): still a change.
    expect(changeOf("workspace-1", null)).toEqual({
      status: 409,
      code: "WORKSPACE_CHANGED",
    })
  })
})

function appWith(activeOrganizationId: string | null) {
  const app = new Hono<{
    Variables: { session: { activeOrganizationId: string | null } }
  }>()
  app.onError(handleError)
  app.use(async (c, next) => {
    c.set("session", { activeOrganizationId })
    await next()
  })
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double for the session variables the middleware reads
  app.use(requireSameWorkspace as never)
  app.get("/x", (c) => c.json({ ok: true }))
  return app
}

describe("requireSameWorkspace", () => {
  test("lets a matching or absent header through", async () => {
    const app = appWith("workspace-1")
    expect((await app.request("/x")).status).toBe(200)
    const ok = await app.request("/x", {
      headers: { [WORKSPACE_ID_HEADER]: "workspace-1" },
    })
    expect(ok.status).toBe(200)
  })

  test("rejects a different workspace with the WORKSPACE_CHANGED body", async () => {
    const response = await appWith("workspace-2").request("/x", {
      headers: { [WORKSPACE_ID_HEADER]: "workspace-1" },
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: "WORKSPACE_CHANGED" })
  })
})
