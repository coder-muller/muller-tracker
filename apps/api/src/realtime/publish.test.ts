import { describe, expect, test } from "bun:test"

import { MAX_TARGETS } from "./message"
import { changeNotification, userChangeNotifications } from "./publish"

describe("userChangeNotifications", () => {
  test("builds one notification per distinct person", () => {
    const notifications = userChangeNotifications({
      userIds: ["a", "b", "a"],
      topics: ["workspaces"],
      origin: "origin-1234",
      actorId: "a",
    })
    expect(notifications).toEqual([
      {
        kind: "user",
        userId: "a",
        topics: ["workspaces"],
        origin: "origin-1234",
        actorId: "a",
      },
      {
        kind: "user",
        userId: "b",
        topics: ["workspaces"],
        origin: "origin-1234",
        actorId: "a",
      },
    ])
  })

  test("leaves origin and actor out when the request had none", () => {
    expect(
      userChangeNotifications({ userIds: ["a"], topics: ["session"] })
    ).toEqual([{ kind: "user", userId: "a", topics: ["session"] }])
  })

  test("is empty without people", () => {
    expect(
      userChangeNotifications({ userIds: [], topics: ["session"] })
    ).toEqual([])
  })
})

describe("changeNotification targets", () => {
  const base = { workspaceId: "w1", topics: ["members" as const] }

  test("carries distinct ids", () => {
    expect(changeNotification({ ...base, targets: ["a", "b", "a"] })).toEqual({
      kind: "change",
      workspaceId: "w1",
      topics: ["members"],
      targets: ["a", "b"],
    })
  })

  test("omits them when empty or over the limit", () => {
    const many = Array.from({ length: MAX_TARGETS + 1 }, (_, i) => `id-${i}`)
    for (const targets of [undefined, [], many]) {
      expect("targets" in changeNotification({ ...base, targets })).toBe(false)
    }
    const exact = many.slice(0, MAX_TARGETS)
    expect(changeNotification({ ...base, targets: exact })).toMatchObject({
      targets: exact,
    })
  })
})
