import { describe, expect, test } from "bun:test"

import { userChangeNotifications } from "./publish"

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
