import { describe, expect, test } from "bun:test"

import {
  encodeNotification,
  MAX_TARGETS,
  parseNotification,
  parseOrigin,
  type Notification,
} from "./message"

describe("notifications", () => {
  test("round-trip and stay tiny", () => {
    const all: Notification[] = [
      {
        kind: "change",
        workspaceId: "ws_123",
        topics: ["workspace", "members", "invitations", "audit"],
        origin: "tab_abcdefgh",
        actorId: "user_1",
        userId: "user_1",
      },
      {
        kind: "user",
        userId: "user_1",
        topics: ["workspaces", "session", "invitations", "account", "security"],
        origin: "tab_abcdefgh",
        actorId: "user_1",
      },
      { kind: "revoke", workspaceId: "ws_123", userId: "user_1" },
      { kind: "revoke-user", userId: "user_1" },
      { kind: "activity" },
      { kind: "ping" },
    ]
    for (const notification of all) {
      const raw = encodeNotification(notification)
      expect(raw.length).toBeLessThan(300)
      expect(parseNotification(raw)).toEqual(notification)
    }
  })

  test("drops anything off-shape", () => {
    for (const raw of [
      "nope",
      "{}",
      '{"kind":"change","workspaceId":"w","topics":[]}',
      '{"kind":"change","workspaceId":"w","topics":["secrets"]}',
      // A user topic is not a workspace topic, and the other way around.
      '{"kind":"change","workspaceId":"w","topics":["account"]}',
      '{"kind":"user","userId":"u","topics":["members"]}',
      '{"kind":"user","topics":["account"]}',
      '{"kind":"change","workspaceId":"w","topics":["members"],"origin":"a b"}',
      '{"kind":"revoke"}',
      '{"kind":"revoke-user"}',
    ]) {
      expect(parseNotification(raw)).toBeNull()
    }
  })
})

const ids = (count: number) =>
  Array.from({ length: count }, () => crypto.randomUUID())
const change = (targets: unknown) =>
  JSON.stringify({
    kind: "change",
    workspaceId: "ws_123",
    topics: ["members", "invitations"],
    targets,
  })

describe("targets", () => {
  test("a change carries up to 100 record ids", () => {
    const some = ids(3)
    expect(parseNotification(change(some))).toMatchObject({ targets: some })
    const most = ids(MAX_TARGETS)
    expect(parseNotification(change(most))).toMatchObject({ targets: most })
    // Without them, the change still parses: clients refetch broadly.
    const bare = parseNotification(
      '{"kind":"change","workspaceId":"w","topics":["members"]}'
    )
    expect(bare).not.toBeNull()
    expect(bare && "targets" in bare).toBe(false)
  })

  test("drops a change whose targets are off-shape", () => {
    for (const targets of [
      [],
      ids(MAX_TARGETS + 1),
      [""],
      ["x".repeat(65)],
      ["bad\u0000id"],
      [1],
      "not-a-list",
    ]) {
      expect(parseNotification(change(targets))).toBeNull()
    }
  })

  test("the largest signal stays well under NOTIFY's 8000 bytes", () => {
    const raw = encodeNotification({
      kind: "change",
      workspaceId: crypto.randomUUID(),
      topics: ["workspace", "members", "invitations", "audit"],
      origin: "x".repeat(64),
      actorId: crypto.randomUUID(),
      userId: crypto.randomUUID(),
      targets: ids(MAX_TARGETS),
    })
    expect(new TextEncoder().encode(raw).length).toBeLessThan(5000)
    expect(parseNotification(raw)).not.toBeNull()
  })
})

describe("parseOrigin", () => {
  test("accepts short opaque ids only", () => {
    expect(parseOrigin("abcDEF123_-x")).toBe("abcDEF123_-x")
    expect(parseOrigin("short")).toBeUndefined()
    expect(parseOrigin("has space in it")).toBeUndefined()
    expect(parseOrigin("x".repeat(65))).toBeUndefined()
    expect(parseOrigin(undefined)).toBeUndefined()
    expect(parseOrigin("")).toBeUndefined()
  })
})
