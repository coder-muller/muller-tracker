import { describe, expect, test } from "bun:test"

import { ApiError } from "../http/errors"
import type { Executor } from "../workspaces/db"
import { decodeCursor, encodeCursor } from "./list"
import { recordAudit } from "./record"

describe("audit cursor", () => {
  test("round-trips the time and id", () => {
    const at = new Date("2026-03-04T05:06:07.089Z")
    const cursor = encodeCursor({ at, id: "abc-123" })
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeCursor(cursor)).toEqual({ at, id: "abc-123" })
  })

  test("rejects anything it did not issue", () => {
    const bad = [
      "",
      "not a cursor",
      Buffer.from("nodate|id").toString("base64url"),
      Buffer.from("2026-03-04T05:06:07.089Z").toString("base64url"),
      Buffer.from("2026-03-04T05:06:07.089Z|a|b").toString("base64url"),
      Buffer.from("2026-03-04|id").toString("base64url"),
    ]
    for (const value of bad) {
      expect(() => decodeCursor(value)).toThrow(ApiError)
    }
  })
})

/** The row `recordAudit` hands to the insert when there is no snapshot. */
async function storedRow(input: Parameters<typeof recordAudit>[1]) {
  let stored: Record<string, unknown> | undefined
  const executor = {
    insert: () => ({
      values: (row: Record<string, unknown>) => {
        stored = row
        return Promise.resolve()
      },
    }),
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a stub that keeps the row
  await recordAudit(executor as unknown as Executor, input)
  return stored
}

describe("recordAudit", () => {
  test("stores the actor, target and details as given", async () => {
    const row = await storedRow({
      organizationId: "org",
      actor: { id: "u1", name: "Ana" },
      action: "member.remove",
      target: { id: "u2", label: "Bia" },
      details: { accessPreset: "basic" },
    })
    expect(row).toMatchObject({
      organizationId: "org",
      actorId: "u1",
      actorName: "Ana",
      action: "member.remove",
      targetId: "u2",
      targetLabel: "Bia",
      details: { accessPreset: "basic" },
    })
    expect(row?.createdAt).toBeInstanceOf(Date)
  })

  test("a system action has no actor", async () => {
    const row = await storedRow({
      organizationId: "org",
      actor: null,
      action: "workspace.create",
    })
    expect(row).toMatchObject({ actorId: null, actorName: null, details: {} })
  })
})
