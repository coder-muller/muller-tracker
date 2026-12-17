/* oxlint-disable eslint/no-await-in-loop -- calls against one key are sequential on purpose */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { eq } from "drizzle-orm"

import { app } from "../app"
import { getDb } from "../db"
import { apikeys } from "../db/schema"
import {
  defaultAgentAvatar,
  AGENT_KEY_PREFIX,
  type CreatedAgentKey,
  type WireAgentKey,
} from "./shared"
import { verifyAgentKey } from "./agent-keys"
import {
  createTestWorkspace,
  read,
  type TestWorkspace,
} from "./integration-support"

/**
 * Agent keys through the real routes: made by a member, bound to the
 * workspace, shown once, verified by the plugin, revoked at once, audited.
 */
let ws: TestWorkspace
let created: CreatedAgentKey

beforeAll(async () => {
  ws = await createTestWorkspace("keys")
})
afterAll(async () => {
  await ws.cleanup()
})

describe("agent keys", () => {
  test("a key is made once, with its plain value in the response only", async () => {
    const res = await ws.call("POST", "/workspaces/agents/keys", {
      name: "Claude Code no Mac",
    })
    expect(res.status).toBe(201)
    created = (await read<{ key: CreatedAgentKey }>(res)).key
    expect(created.key.startsWith(AGENT_KEY_PREFIX)).toBe(true)
    expect(created.key.length).toBeGreaterThan(40)
    expect(created.name).toBe("Claude Code no Mac")
    expect(created.start).toBe(created.key.slice(0, 6))

    const listed = await ws.call("GET", "/workspaces/agents/keys")
    const { keys } = await read<{ keys: WireAgentKey[] }>(listed)
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatchObject({
      id: created.id,
      name: "Claude Code no Mac",
      mine: true,
      ownerName: ws.userName,
      lastUsedAt: null,
    })
    expect(JSON.stringify(keys)).not.toContain(created.key)

    // Stored hashed: the plain key is nowhere in the table.
    const [row] = await getDb()
      .select({ key: apikeys.key, metadata: apikeys.metadata })
      .from(apikeys)
      .where(eq(apikeys.id, created.id))
    expect(row?.key).not.toBe(created.key)
    expect(JSON.parse(row?.metadata ?? "{}")).toEqual({
      workspaceId: ws.workspaceId,
      avatar: defaultAgentAvatar("Claude Code no Mac"),
    })
  })

  test("a key made without a look gets a palette from its name, and a bad look is refused", async () => {
    expect(created.avatar).toEqual(defaultAgentAvatar("Claude Code no Mac"))
    expect(created.lastClient).toBeNull()

    const bad = await ws.call("POST", "/workspaces/agents/keys", {
      name: "Com visual ruim",
      avatar: { palette: "oceano", icon: "unicorn" },
    })
    expect(bad.status).toBe(400)

    const picked = await ws.call("POST", "/workspaces/agents/keys", {
      name: "Com visual",
      avatar: { palette: "mata", icon: "brain" },
    })
    expect(picked.status).toBe(201)
    const key = (await read<{ key: CreatedAgentKey }>(picked)).key
    expect(key.avatar).toEqual({ palette: "mata", icon: "brain" })
    await ws.call("DELETE", `/workspaces/agents/keys/${key.id}`)
  })

  test("the name needs a few characters", async () => {
    const res = await ws.call("POST", "/workspaces/agents/keys", { name: "x" })
    expect(res.status).toBe(400)
  })

  test("verifies a key to its workspace and records that it was used", async () => {
    const verified = await verifyAgentKey(created.key)
    expect(verified).toMatchObject({
      keyId: created.id,
      name: "Claude Code no Mac",
      workspaceId: ws.workspaceId,
      userId: ws.userId,
    })
    const { keys } = await read<{ keys: WireAgentKey[] }>(
      await ws.call("GET", "/workspaces/agents/keys")
    )
    expect(keys[0]?.lastUsedAt).toBeString()
  })

  test("rejects keys that are wrong", async () => {
    expect(await verifyAgentKey(`${AGENT_KEY_PREFIX}nope`)).toMatchObject({
      status: 401,
      code: "INVALID_API_KEY",
    })
    expect(await verifyAgentKey("")).toMatchObject({ status: 401 })
  })

  test("the plugin's own routes are closed", async () => {
    for (const [method, path] of [
      ["POST", "/auth/api-key/create"],
      ["GET", "/auth/api-key/list"],
      ["GET", "/auth/api-key/get?id=x"],
      ["POST", "/auth/api-key/update"],
      ["POST", "/auth/api-key/delete"],
      ["POST", "/auth/api-key/verify"],
    ] as const) {
      const res = await Promise.resolve(
        app.request(`/api${path}`, {
          method,
          headers: {
            origin: "http://localhost:5173",
            "content-type": "application/json",
          },
          body: method === "POST" ? "{}" : undefined,
        })
      )
      expect(res.status).toBe(404)
    }
  })

  test("a key is limited per minute", async () => {
    const res = await ws.call("POST", "/workspaces/agents/keys", {
      name: "Agente limitado",
    })
    const limited = (await read<{ key: CreatedAgentKey }>(res)).key
    await getDb()
      .update(apikeys)
      .set({ rateLimitMax: 3 })
      .where(eq(apikeys.id, limited.id))

    const outcomes: string[] = []
    for (let call = 0; call < 5; call++) {
      const result = await verifyAgentKey(limited.key)
      outcomes.push("keyId" in result ? "ok" : String(result.status))
    }
    expect(outcomes).toEqual(["ok", "ok", "ok", "429", "429"])
    const blocked = await verifyAgentKey(limited.key)
    expect(blocked).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    })
    expect("retryAfterSeconds" in blocked).toBe(true)
  })

  test("a key only works while its person belongs to the workspace it is bound to", async () => {
    const res = await ws.call("POST", "/workspaces/agents/keys", {
      name: "Agente que sai",
    })
    const leaving = (await read<{ key: CreatedAgentKey }>(res)).key
    expect(await verifyAgentKey(leaving.key)).toHaveProperty("keyId")

    // Bound to a workspace the person is not in (as after being removed).
    await getDb()
      .update(apikeys)
      .set({ metadata: JSON.stringify({ workspaceId: "someone-elses" }) })
      .where(eq(apikeys.id, leaving.id))
    expect(await verifyAgentKey(leaving.key)).toMatchObject({
      status: 403,
      code: "NOT_A_MEMBER",
    })
    const { keys } = await read<{ keys: WireAgentKey[] }>(
      await ws.call("GET", "/workspaces/agents/keys")
    )
    expect(keys.map((key) => key.id)).not.toContain(leaving.id)
  })

  test("revoking ends a key at once and is audited", async () => {
    const res = await ws.call("DELETE", `/workspaces/agents/keys/${created.id}`)
    expect(res.status).toBe(200)
    expect(await verifyAgentKey(created.key)).toMatchObject({
      status: 401,
      code: "INVALID_API_KEY",
    })
    expect(
      (await ws.call("DELETE", `/workspaces/agents/keys/${created.id}`)).status
    ).toBe(404)

    const audit = await read<{
      entries: { action: string; target: { label: string } | null }[]
    }>(await ws.call("GET", "/workspaces/audit?domain=agent"))
    const actions = audit.entries.map((entry) => entry.action)
    expect(actions).toContain("agent.create")
    expect(actions).toContain("agent.revoke")
    expect(
      audit.entries.find((entry) => entry.action === "agent.revoke")?.target
        ?.label
    ).toBe("Claude Code no Mac")
  })
})
