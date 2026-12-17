import { describe, expect, test } from "bun:test"

import {
  allKeys,
  keysForTopics,
  parseChange,
  reconnectDelay,
} from "@/lib/realtime/invalidation"

describe("keysForTopics", () => {
  test("maps each topic to its query prefixes, the audit log always among them", () => {
    expect(keysForTopics("w1", ["workspace"])).toEqual([
      ["workspace", "w1", "current"],
      ["workspace", "w1", "audit"],
      ["workspaces", "mine"],
    ])
    expect(keysForTopics("w1", ["members"])).toEqual([
      ["workspace", "w1", "members"],
      ["workspace", "w1", "audit"],
    ])
    // The pending invitations are part of the members query.
    expect(keysForTopics("w1", ["invitations"])).toEqual(
      keysForTopics("w1", ["members"])
    )
    expect(keysForTopics("w1", ["me"])).toEqual([
      ["workspace", "w1", "current"],
      ["workspace", "w1", "members"],
      ["workspace", "w1", "audit"],
      ["workspaces", "mine"],
    ])
  })

  test("several topics add their keys in order", () => {
    expect(keysForTopics("w1", ["members", "invitations"])).toHaveLength(4)
  })

  test("a full resync covers the whole workspace scope", () => {
    expect(allKeys("w1")).toEqual([
      ["workspace", "w1"],
      ["workspaces", "mine"],
    ])
  })
})

describe("parseChange", () => {
  test("keeps known topics and the origin", () => {
    expect(
      parseChange('{"topics":["members","nope"],"at":1,"origin":"abc"}')
    ).toEqual({ topics: ["members"], origin: "abc" })
    expect(parseChange('{"topics":["workspace"],"origin":null}')).toEqual({
      topics: ["workspace"],
      origin: null,
    })
  })

  test("survives garbage", () => {
    expect(parseChange("nope")).toEqual({ topics: [], origin: null })
    expect(parseChange("null")).toEqual({ topics: [], origin: null })
  })
})

describe("reconnectDelay", () => {
  test("backs off with jitter up to the cap", () => {
    expect(reconnectDelay(0, 0)).toBe(2500)
    expect(reconnectDelay(0, 1)).toBe(5000)
    expect(reconnectDelay(30, 1)).toBe(120_000)
  })
})
