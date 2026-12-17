import { afterEach, describe, expect, test } from "bun:test"

import { MAX_STREAMS, MAX_STREAMS_PER_USER } from "./constants"
import { backoffDelay } from "./listener"
import {
  dispatch,
  isAtCapacity,
  isUserAtCapacity,
  resyncAll,
  subscribe,
  subscribeAdmin,
  type AdminEvent,
  type RoomEvent,
} from "./rooms"

const releases: (() => void)[] = []

function join(workspaceId: string, userId: string) {
  const events: RoomEvent[] = []
  const release = subscribe(workspaceId, userId, (event) => events.push(event))
  if (!release) throw new Error("full")
  releases.push(release)
  return { events, release }
}

afterEach(() => {
  for (const release of releases.splice(0)) release()
})

describe("rooms", () => {
  test("a change reaches only the streams of its workspace", () => {
    const a = join("workspace-a", "u1")
    const b = join("workspace-b", "u1")
    dispatch(
      {
        kind: "change",
        workspaceId: "workspace-a",
        topics: ["members"],
        origin: "tab",
        actorId: "u1",
      },
      42
    )
    expect(a.events).toEqual([
      { type: "change", topics: ["members"], at: 42, origin: "tab" },
    ])
    expect(b.events).toEqual([])
  })

  test("a targeted change reaches only that person's streams", () => {
    const mine = join("workspace-a", "u1")
    const mineToo = join("workspace-a", "u1")
    const other = join("workspace-a", "u2")
    dispatch(
      {
        kind: "change",
        workspaceId: "workspace-a",
        topics: ["members"],
        userId: "u1",
      },
      7
    )
    expect(mine.events).toHaveLength(1)
    expect(mineToo.events).toHaveLength(1)
    expect(other.events).toEqual([])
  })

  test("the origin is echoed to the actor's streams only", () => {
    const actor = join("workspace-a", "u1")
    const actorTab = join("workspace-a", "u1")
    const other = join("workspace-a", "u2")
    dispatch(
      {
        kind: "change",
        workspaceId: "workspace-a",
        topics: ["members"],
        origin: "forged-tab-id",
        actorId: "u1",
      },
      1
    )
    expect(actor.events).toEqual([
      { type: "change", topics: ["members"], at: 1, origin: "forged-tab-id" },
    ])
    expect(actorTab.events[0]).toMatchObject({ origin: "forged-tab-id" })
    expect(other.events).toEqual([
      { type: "change", topics: ["members"], at: 1, origin: undefined },
    ])
  })

  test("a change without an actor never carries an origin", () => {
    const a = join("workspace-a", "u1")
    dispatch(
      {
        kind: "change",
        workspaceId: "workspace-a",
        topics: ["workspace"],
        origin: "tab-12345",
      },
      1
    )
    expect(a.events[0]).toMatchObject({ origin: undefined })
  })

  test("revoke closes one person, or everyone without a user", () => {
    const one = join("workspace-a", "u1")
    const two = join("workspace-a", "u2")
    dispatch({ kind: "revoke", workspaceId: "workspace-a", userId: "u1" })
    expect(one.events).toEqual([{ type: "revoked" }])
    expect(two.events).toEqual([])
    dispatch({ kind: "revoke", workspaceId: "workspace-a" })
    expect(two.events).toEqual([{ type: "revoked" }])
  })

  test("pings and unknown workspaces are ignored; resync reaches everyone", () => {
    const a = join("workspace-a", "u1")
    const b = join("workspace-b", "u2")
    dispatch({ kind: "ping" })
    dispatch({ kind: "change", workspaceId: "nowhere", topics: ["workspace"] })
    expect(a.events).toEqual([])
    resyncAll()
    expect(a.events).toEqual([{ type: "resync" }])
    expect(b.events).toEqual([{ type: "resync" }])
  })

  test("a released stream hears nothing, and releasing twice is safe", () => {
    const a = join("workspace-a", "u1")
    a.release()
    a.release()
    dispatch({
      kind: "change",
      workspaceId: "workspace-a",
      topics: ["workspace"],
    })
    expect(a.events).toEqual([])
  })

  test("a throwing subscriber does not block the others", () => {
    releases.push(
      subscribe("workspace-a", "u1", () => {
        throw new Error("dead")
      }) ?? (() => {})
    )
    const ok = join("workspace-a", "u2")
    dispatch({
      kind: "change",
      workspaceId: "workspace-a",
      topics: ["workspace"],
    })
    expect(ok.events).toHaveLength(1)
  })

  test("refuses streams past the cap and frees the slot on release", () => {
    for (let i = 0; i < MAX_STREAMS; i += 1) join("workspace-cap", `u${i}`)
    expect(isAtCapacity()).toBe(true)
    expect(subscribe("workspace-cap", "late", () => {})).toBeNull()
    releases.pop()?.()
    expect(isAtCapacity()).toBe(false)
  })
})

describe("per-user cap", () => {
  test("refuses a person's streams past the cap and frees slots on release", () => {
    for (let i = 0; i < MAX_STREAMS_PER_USER; i += 1)
      join("workspace-u", "heavy")
    expect(isUserAtCapacity("heavy")).toBe(true)
    expect(isUserAtCapacity("light")).toBe(false)
    expect(subscribe("workspace-u", "heavy", () => {})).toBeNull()
    // Another person, and another workspace for the same person, still count.
    expect(subscribe("workspace-v", "heavy", () => {})).toBeNull()
    join("workspace-u", "light")
    releases.shift()?.()
    expect(isUserAtCapacity("heavy")).toBe(false)
    join("workspace-u", "heavy")
  })
})

describe("backoffDelay", () => {
  test("grows, jitters and caps", () => {
    expect(backoffDelay(0, 0)).toBe(500)
    expect(backoffDelay(0, 1)).toBe(1000)
    expect(backoffDelay(3, 1)).toBe(8000)
    expect(backoffDelay(20, 1)).toBe(30_000)
    expect(backoffDelay(20, 0)).toBe(15_000)
  })
})

describe("admin activity streams", () => {
  test("hear that any workspace changed, but nothing about which or who", () => {
    const events: AdminEvent[] = []
    const release = subscribeAdmin("admin", (event) => events.push(event))
    if (!release) throw new Error("full")
    releases.push(release)

    dispatch({
      kind: "change",
      workspaceId: "workspace-without-streams",
      topics: ["members"],
      actorId: "u1",
      origin: "tab-origin-1",
      userId: "u1",
    })
    dispatch({ kind: "revoke", workspaceId: "workspace-a", userId: "u1" })
    dispatch({ kind: "ping" })

    expect(events).toEqual([{ type: "activity" }])
  })

  test("hear a platform activity signal, and no workspace stream does", () => {
    const events: AdminEvent[] = []
    const release = subscribeAdmin("admin", (event) => events.push(event))
    if (!release) throw new Error("full")
    releases.push(release)
    const inside = join("workspace-a", "u1")

    dispatch({ kind: "activity" })

    expect(events).toEqual([{ type: "activity" }])
    expect(inside.events).toEqual([])
  })

  test("are told to refetch when the listener reconnects", () => {
    const events: AdminEvent[] = []
    const release = subscribeAdmin("admin", (event) => events.push(event))
    if (!release) throw new Error("full")
    releases.push(release)

    resyncAll()
    expect(events).toEqual([{ type: "resync" }])
  })

  test("count against the per-person limit like any stream", () => {
    for (let i = 0; i < MAX_STREAMS_PER_USER; i++) {
      const release = subscribeAdmin("admin", () => {})
      if (!release) throw new Error("full too early")
      releases.push(release)
    }
    expect(subscribeAdmin("admin", () => {})).toBeNull()
    expect(subscribe("workspace-a", "admin", () => {})).toBeNull()
  })
})
