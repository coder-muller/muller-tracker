import { describe, expect, test } from "bun:test"

import {
  allKeys,
  keysForUserTopics,
  fetchedBefore,
  keysForWorkspaceTopics,
  needsSessionRefresh,
  parseChange,
  reconnectDelay,
} from "@/lib/realtime/invalidation"

describe("keysForWorkspaceTopics", () => {
  test("maps each topic to its query prefixes, the audit log always among them", () => {
    expect(keysForWorkspaceTopics("w1", ["workspace"])).toEqual([
      ["workspace", "w1", "current"],
      ["workspace", "w1", "audit"],
    ])
    expect(keysForWorkspaceTopics("w1", ["members"])).toEqual([
      ["workspace", "w1", "members"],
      ["workspace", "w1", "current"],
      ["workspace", "w1", "audit"],
    ])
    // The pending invitations are part of the members query.
    expect(keysForWorkspaceTopics("w1", ["invitations"])).toEqual([
      ["workspace", "w1", "members"],
      ["workspace", "w1", "audit"],
    ])
  })

  test("several topics add their keys in order", () => {
    expect(
      keysForWorkspaceTopics("w1", ["members", "invitations"])
    ).toHaveLength(5)
  })
})

describe("keysForUserTopics", () => {
  test("names exact queries, never a whole scope", () => {
    expect(keysForUserTopics(["workspaces"])).toEqual([
      ["workspaces", "mine"],
      ["account", "owned-workspaces"],
    ])
    expect(keysForUserTopics(["invitations"])).toEqual([
      ["invitations", "mine"],
    ])
    expect(keysForUserTopics(["security"])).toEqual([
      ["account", "sessions"],
      ["account", "passkeys"],
    ])
    // `session` only re-reads the router context: no query of its own.
    expect(keysForUserTopics(["session"])).toEqual([])
  })

  test("a new name or address refreshes the members of the workspace on screen", () => {
    expect(keysForUserTopics(["account"], "w1")).toEqual([
      ["workspace", "w1", "members"],
      ["account", "owned-workspaces"],
    ])
    expect(keysForUserTopics(["account"])).toEqual([
      ["account", "owned-workspaces"],
    ])
  })

  test("session and account re-read the session", () => {
    expect(needsSessionRefresh(["session"])).toBe(true)
    expect(needsSessionRefresh(["account"])).toBe(true)
    expect(needsSessionRefresh(["workspaces", "invitations"])).toBe(false)
  })
})

describe("allKeys", () => {
  test("a full resync covers the workspace on screen and my lists", () => {
    expect(allKeys("w1")).toEqual([
      ["workspace", "w1", "current"],
      ["workspace", "w1", "members"],
      ["workspace", "w1", "audit"],
      ["workspaces", "mine"],
      ["invitations", "mine"],
      ["account", "owned-workspaces"],
      ["account", "sessions"],
      ["account", "passkeys"],
    ])
  })

  test("without a workspace only my lists", () => {
    expect(allKeys(null)).toEqual([
      ["workspaces", "mine"],
      ["invitations", "mine"],
      ["account", "owned-workspaces"],
      ["account", "sessions"],
      ["account", "passkeys"],
    ])
  })
})

describe("parseChange", () => {
  test("keeps the room, the known topics and the origin", () => {
    expect(
      parseChange(
        '{"room":"workspace","topics":["members","nope"],"at":1,"origin":"abc"}'
      )
    ).toEqual({ room: "workspace", topics: ["members"], origin: "abc" })
    expect(
      parseChange('{"room":"user","topics":["workspaces"],"origin":null}')
    ).toEqual({ room: "user", topics: ["workspaces"], origin: null })
  })

  test("a topic of the other room is dropped", () => {
    expect(
      parseChange('{"room":"user","topics":["members","account"]}')
    ).toEqual({ room: "user", topics: ["account"], origin: null })
    expect(
      parseChange('{"room":"workspace","topics":["account"]}').topics
    ).toEqual([])
  })

  test("survives garbage", () => {
    expect(parseChange("nope").topics).toEqual([])
    expect(parseChange("null").topics).toEqual([])
    expect(parseChange('{"topics":["members"]}').topics).toEqual([])
  })
})

describe("reconnectDelay", () => {
  test("backs off with jitter up to the cap", () => {
    // The first window is 2 to 10 s: a deploy's streams do not all return
    // in the same second.
    expect(reconnectDelay(0, 0)).toBe(2000)
    expect(reconnectDelay(0, 1)).toBe(10_000)
    expect(reconnectDelay(30, 1)).toBe(120_000)
    expect(reconnectDelay(30, 0)).toBe(24_000)
  })
})

describe("fetchedBefore", () => {
  test("skips queries fetched at or after the stream started opening", () => {
    expect(fetchedBefore(999, 1000)).toBe(true)
    expect(fetchedBefore(1000, 1000)).toBe(false)
    expect(fetchedBefore(1500, 1000)).toBe(false)
    // Never fetched.
    expect(fetchedBefore(0, 1000)).toBe(true)
  })
})
