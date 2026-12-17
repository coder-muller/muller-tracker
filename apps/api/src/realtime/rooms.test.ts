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

function join(userId: string, workspaceId: string | null) {
  const events: RoomEvent[] = []
  const release = subscribe(userId, workspaceId, (event) => events.push(event))
  if (!release) throw new Error("full")
  releases.push(release)
  return { events, release }
}

afterEach(() => {
  for (const release of releases.splice(0)) release()
})

describe("workspace room", () => {
  test("a change reaches only the streams of its workspace", () => {
    const a = join("u1", "w-a")
    const b = join("u1", "w-b")
    const none = join("u1", null)
    dispatch(
      {
        kind: "change",
        workspaceId: "w-a",
        topics: ["members"],
        origin: "tab",
        actorId: "u1",
      },
      42
    )
    expect(a.events).toEqual([
      {
        type: "change",
        room: "workspace",
        topics: ["members"],
        at: 42,
        origin: "tab",
      },
    ])
    expect(b.events).toEqual([])
    expect(none.events).toEqual([])
  })

  test("the targets reach every stream of the room, untouched", () => {
    const actor = join("u1", "w-a")
    const other = join("u2", "w-a")
    dispatch(
      {
        kind: "change",
        workspaceId: "w-a",
        topics: ["members"],
        origin: "tab-12345",
        actorId: "u1",
        targets: ["r1", "r2"],
      },
      42
    )
    expect(actor.events[0]).toMatchObject({ targets: ["r1", "r2"] })
    expect(other.events[0]).toMatchObject({ targets: ["r1", "r2"] })
  })

  test("a targeted change reaches only that person's streams", () => {
    const mine = join("u1", "w-a")
    const mineToo = join("u1", "w-a")
    const other = join("u2", "w-a")
    dispatch(
      { kind: "change", workspaceId: "w-a", topics: ["members"], userId: "u1" },
      7
    )
    expect(mine.events).toHaveLength(1)
    expect(mineToo.events).toHaveLength(1)
    expect(other.events).toEqual([])
  })

  test("the origin is echoed to the actor's streams only", () => {
    const actor = join("u1", "w-a")
    const actorTab = join("u1", "w-a")
    const other = join("u2", "w-a")
    dispatch(
      {
        kind: "change",
        workspaceId: "w-a",
        topics: ["members"],
        origin: "forged-tab-id",
        actorId: "u1",
      },
      1
    )
    expect(actor.events[0]).toMatchObject({ origin: "forged-tab-id" })
    expect(actorTab.events[0]).toMatchObject({ origin: "forged-tab-id" })
    expect(other.events).toEqual([
      {
        type: "change",
        room: "workspace",
        topics: ["members"],
        at: 1,
        origin: undefined,
      },
    ])
  })

  test("a change without an actor never carries an origin", () => {
    const a = join("u1", "w-a")
    dispatch(
      {
        kind: "change",
        workspaceId: "w-a",
        topics: ["workspace"],
        origin: "tab-12345",
      },
      1
    )
    expect(a.events[0]).toMatchObject({ origin: undefined })
  })

  test("revoke closes one person, or everyone without a user", () => {
    const one = join("u1", "w-a")
    const two = join("u2", "w-a")
    dispatch({ kind: "revoke", workspaceId: "w-a", userId: "u1" })
    expect(one.events).toEqual([{ type: "revoked" }])
    expect(two.events).toEqual([])
    dispatch({ kind: "revoke", workspaceId: "w-a" })
    expect(two.events).toEqual([{ type: "revoked" }])
  })
})

describe("user room", () => {
  test("a user change reaches only that person's streams, in any workspace", () => {
    const here = join("u1", "w-a")
    const there = join("u1", "w-b")
    const bare = join("u1", null)
    const other = join("u2", "w-a")
    dispatch(
      { kind: "user", userId: "u1", topics: ["invitations"], actorId: "u9" },
      5
    )
    for (const stream of [here, there, bare]) {
      expect(stream.events).toEqual([
        {
          type: "change",
          room: "user",
          topics: ["invitations"],
          at: 5,
          origin: undefined,
        },
      ])
    }
    expect(other.events).toEqual([])
  })

  test("the origin is echoed only when the person made the change", () => {
    const mine = join("u1", null)
    dispatch({
      kind: "user",
      userId: "u1",
      topics: ["account"],
      origin: "tab-12345",
      actorId: "u2",
    })
    dispatch({
      kind: "user",
      userId: "u1",
      topics: ["account"],
      origin: "tab-12345",
      actorId: "u1",
    })
    expect(mine.events[0]).toMatchObject({ origin: undefined })
    expect(mine.events[1]).toMatchObject({ origin: "tab-12345" })
  })

  test("a workspace change never reaches a stream that only has the user room", () => {
    const bare = join("u1", null)
    dispatch({ kind: "change", workspaceId: "w-a", topics: ["members"] })
    dispatch({ kind: "revoke", workspaceId: "w-a" })
    expect(bare.events).toEqual([])
  })

  test("revoke-user closes every stream of the person and no one else's", () => {
    const one = join("u1", "w-a")
    const two = join("u1", null)
    const other = join("u2", "w-a")
    dispatch({ kind: "revoke-user", userId: "u1" })
    expect(one.events).toEqual([{ type: "revoked" }])
    expect(two.events).toEqual([{ type: "revoked" }])
    expect(other.events).toEqual([])
  })
})

describe("rooms", () => {
  test("pings and unknown rooms are ignored; resync reaches each stream once", () => {
    const a = join("u1", "w-a")
    const b = join("u2", "w-b")
    dispatch({ kind: "ping" })
    dispatch({ kind: "change", workspaceId: "nowhere", topics: ["workspace"] })
    dispatch({ kind: "user", userId: "nobody", topics: ["account"] })
    expect(a.events).toEqual([])
    resyncAll()
    expect(a.events).toEqual([{ type: "resync" }])
    expect(b.events).toEqual([{ type: "resync" }])
  })

  test("a released stream hears nothing, and releasing twice is safe", () => {
    const a = join("u1", "w-a")
    a.release()
    a.release()
    dispatch({ kind: "change", workspaceId: "w-a", topics: ["workspace"] })
    dispatch({ kind: "user", userId: "u1", topics: ["account"] })
    expect(a.events).toEqual([])
  })

  test("a throwing subscriber does not block the others", () => {
    releases.push(
      subscribe("u1", "w-a", () => {
        throw new Error("dead")
      }) ?? (() => {})
    )
    const ok = join("u2", "w-a")
    dispatch({ kind: "change", workspaceId: "w-a", topics: ["workspace"] })
    expect(ok.events).toHaveLength(1)
  })

  test("refuses streams past the cap and frees the slot on release", () => {
    for (let i = 0; i < MAX_STREAMS; i += 1) join(`u${i}`, "w-cap")
    expect(isAtCapacity()).toBe(true)
    expect(subscribe("late", "w-cap", () => {})).toBeNull()
    releases.pop()?.()
    expect(isAtCapacity()).toBe(false)
  })
})

describe("per-user cap", () => {
  test("refuses a person's streams past the cap and frees slots on release", () => {
    for (let i = 0; i < MAX_STREAMS_PER_USER; i += 1) join("heavy", "w-u")
    expect(isUserAtCapacity("heavy")).toBe(true)
    expect(isUserAtCapacity("light")).toBe(false)
    expect(subscribe("heavy", "w-u", () => {})).toBeNull()
    // Another workspace, or none, counts for the same person.
    expect(subscribe("heavy", "w-v", () => {})).toBeNull()
    expect(subscribe("heavy", null, () => {})).toBeNull()
    join("light", "w-u")
    releases.shift()?.()
    expect(isUserAtCapacity("heavy")).toBe(false)
    join("heavy", "w-u")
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

function admin() {
  const events: AdminEvent[] = []
  const release = subscribeAdmin("admin", (event) => events.push(event))
  if (!release) throw new Error("full")
  releases.push(release)
  return events
}

describe("admin activity streams", () => {
  test("hear that any workspace changed, but nothing about which or who", () => {
    const events = admin()

    dispatch({
      kind: "change",
      workspaceId: "workspace-without-streams",
      topics: ["members"],
      actorId: "u1",
      origin: "tab-origin-1",
      userId: "u1",
    })
    dispatch({ kind: "revoke", workspaceId: "w-a", userId: "u1" })
    dispatch({ kind: "user", userId: "u1", topics: ["account"] })
    dispatch({ kind: "ping" })

    expect(events).toEqual([{ type: "activity" }])
  })

  test("hear a platform activity signal, and no workspace stream does", () => {
    const events = admin()
    const inside = join("u1", "w-a")

    dispatch({ kind: "activity" })

    expect(events).toEqual([{ type: "activity" }])
    expect(inside.events).toEqual([])
  })

  test("are told to refetch when the listener reconnects", () => {
    const events = admin()
    resyncAll()
    expect(events).toEqual([{ type: "resync" }])
  })

  test("count against the same limits as the other streams", () => {
    for (let i = 0; i < MAX_STREAMS_PER_USER; i += 1) {
      const release = subscribeAdmin("busy", () => {})
      if (!release) throw new Error("full")
      releases.push(release)
    }
    expect(isUserAtCapacity("busy")).toBe(true)
    expect(subscribeAdmin("busy", () => {})).toBeNull()
    expect(subscribe("busy", "w-a", () => {})).toBeNull()
  })
})

describe("shared events", () => {
  test("every stream of an audience gets the same event object", () => {
    const actorA = join("u1", "w-a")
    const actorB = join("u1", "w-a")
    const otherA = join("u2", "w-a")
    const otherB = join("u3", "w-a")
    dispatch({
      kind: "change",
      workspaceId: "w-a",
      topics: ["members"],
      origin: "tab-12345",
      actorId: "u1",
    })
    expect(actorA.events[0]).toBe(actorB.events[0])
    expect(otherA.events[0]).toBe(otherB.events[0])
    expect(actorA.events[0]).not.toBe(otherA.events[0])
  })

  test("a stream that leaves while being served does not skip the next", () => {
    const first = join("u1", "w-a")
    const second = join("u2", "w-a")
    first.events.push = (...items) => {
      first.release()
      return items.length
    }
    dispatch({ kind: "change", workspaceId: "w-a", topics: ["members"] })
    expect(second.events).toHaveLength(1)
  })
})
