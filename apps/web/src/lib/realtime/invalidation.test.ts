import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test"
import { QueryClient, QueryObserver } from "@tanstack/react-query"

import {
  allKeys,
  keysForUserTopics,
  fetchedBefore,
  keysForWorkspaceTopics,
  needsSessionRefresh,
  parseChange,
  reconnectDelay,
  scheduleInvalidation,
} from "@/lib/realtime/invalidation"
import { COALESCE_MS } from "@/lib/realtime/constants"

describe("keysForWorkspaceTopics", () => {
  test("maps each topic to its query prefixes", () => {
    expect(keysForWorkspaceTopics("w1", ["workspace"])).toEqual([
      ["workspace", "w1", "current"],
    ])
    expect(keysForWorkspaceTopics("w1", ["members"])).toEqual([
      ["workspace", "w1", "members"],
      // A change of access moves my own rights, which `current` carries.
      ["workspace", "w1", "current"],
    ])
    // The pending invitations are part of the members query.
    expect(keysForWorkspaceTopics("w1", ["invitations"])).toEqual([
      ["workspace", "w1", "members"],
    ])
  })

  test("the audit topic names every view of the log under one prefix", () => {
    expect(keysForWorkspaceTopics("w1", ["audit"])).toEqual([
      ["workspace", "w1", "audit", "log"],
      ["workspace", "w1", "audit", "agents"],
    ])
  })

  test("several topics add their keys in order", () => {
    expect(
      keysForWorkspaceTopics("w1", ["members", "invitations", "audit"])
    ).toHaveLength(5)
  })

  test("targets leave the topics' keys alone", () => {
    // The ids narrow what a query refreshes (see `scheduleInvalidation`),
    // never which queries a topic names.
    expect(keysForWorkspaceTopics("w1", ["audit", "members"])).toEqual([
      ["workspace", "w1", "audit", "log"],
      ["workspace", "w1", "audit", "agents"],
      ["workspace", "w1", "members"],
      ["workspace", "w1", "current"],
    ])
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

describe("projects and tasks topics", () => {
  test("projects refresh the project list; tasks, everything about tasks", () => {
    expect(keysForWorkspaceTopics("w1", ["projects"])).toEqual([
      ["workspace", "w1", "projects"],
    ])
    expect(keysForWorkspaceTopics("w1", ["tasks"])).toEqual([
      ["workspace", "w1", "tasks"],
    ])
  })

  test("a tasks frame keeps the ids it names", () => {
    expect(
      parseChange(
        '{"room":"workspace","topics":["tasks"],"targets":["t1","t2"],"origin":null}'
      )
    ).toEqual({
      room: "workspace",
      topics: ["tasks"],
      origin: null,
      targets: ["t1", "t2"],
    })
  })
})

describe("allKeys", () => {
  test("a full resync covers the workspace on screen and my lists", () => {
    expect(allKeys("w1")).toEqual([
      ["workspace", "w1", "current"],
      ["workspace", "w1", "members"],
      ["workspace", "w1", "audit", "log"],
      ["workspace", "w1", "audit", "agents"],
      ["workspace", "w1", "projects"],
      ["workspace", "w1", "tasks"],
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

const listeners = new Set<() => void>()
const doc = {
  hidden: false,
  addEventListener: (_: string, fn: () => void) => listeners.add(fn),
  removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
}
const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document")

// A fake document for the whole file (the flush asks whether the tab is
// hidden), put back after it: other test files must not see it.
beforeAll(() => {
  Object.assign(globalThis, { document: doc })
})

afterAll(() => {
  if (realDocument) Object.defineProperty(globalThis, "document", realDocument)
  else Reflect.deleteProperty(globalThis, "document")
})

afterEach(() => {
  doc.hidden = false
  listeners.clear()
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const members = ["workspace", "w1", "members"]
const held = {
  members: [{ id: "m1" }, { id: "m2" }],
  invitations: [{ id: "i1" }],
}

async function invalidatedBy(targets?: readonly string[]) {
  const client = new QueryClient()
  client.setQueryData(members, held)
  // Another signal in the same window, for the key's other queries.
  scheduleInvalidation(client, [members], null, targets)
  await wait(COALESCE_MS + 50)
  return client.getQueryState(members)?.isInvalidated
}

describe("targets", () => {
  test("a members query naming one of the ids refreshes", async () => {
    expect(await invalidatedBy(["m2"])).toBe(true)
    expect(await invalidatedBy(["x", "i1"])).toBe(true)
  })

  test("a members query holding none of the ids is left alone", async () => {
    expect(await invalidatedBy(["m9"])).toBe(false)
  })

  test("a signal naming nothing refreshes it", async () => {
    expect(await invalidatedBy()).toBe(true)
  })

  test("the ids of several signals join, and one without ids drops them", async () => {
    const client = new QueryClient()
    client.setQueryData(members, held)
    scheduleInvalidation(client, [members], null, ["m9"])
    scheduleInvalidation(client, [members], null, ["m1"])
    await wait(COALESCE_MS + 50)
    expect(client.getQueryState(members)?.isInvalidated).toBe(true)

    const other = new QueryClient()
    other.setQueryData(members, held)
    scheduleInvalidation(other, [members], null, ["m9"])
    scheduleInvalidation(other, [members])
    await wait(COALESCE_MS + 50)
    expect(other.getQueryState(members)?.isInvalidated).toBe(true)
  })

  test("a cache that holds nothing yet refreshes whatever the ids", async () => {
    const client = new QueryClient()
    client.setQueryData(members, { members: [], invitations: [] })
    scheduleInvalidation(client, [members], null, ["m9"])
    await wait(COALESCE_MS + 50)
    expect(client.getQueryState(members)?.isInvalidated).toBe(true)
  })

  test("other queries ignore the ids", async () => {
    const client = new QueryClient()
    const current = ["workspace", "w1", "current"]
    client.setQueryData(current, { workspace: {} })
    scheduleInvalidation(client, [current], null, ["m9"])
    await wait(COALESCE_MS + 50)
    expect(client.getQueryState(current)?.isInvalidated).toBe(true)
  })
})

/** A mounted screen reading `key`, with focus refetch on or off. */
function mount(client: QueryClient, refetchOnWindowFocus: boolean) {
  const reads: number[] = []
  const observer = new QueryObserver(client, {
    queryKey: members,
    queryFn: () => {
      reads.push(Date.now())
      return Promise.resolve(held)
    },
    staleTime: Infinity,
    refetchOnWindowFocus,
  })
  const stop = observer.subscribe(() => {})
  return { reads, stop }
}

describe("signals while the tab is hidden", () => {
  test("a query that does not read again on focus is read once the tab is shown", async () => {
    const client = new QueryClient()
    doc.hidden = false
    const { reads, stop } = mount(client, false)
    await wait(20)
    expect(reads).toHaveLength(1)

    doc.hidden = true
    scheduleInvalidation(client, [members])
    await wait(COALESCE_MS + 50)
    // Marked stale, nothing fetched.
    expect(reads).toHaveLength(1)
    expect(client.getQueryState(members)?.isInvalidated).toBe(true)
    expect(listeners.size).toBe(1)

    doc.hidden = false
    for (const listener of listeners) listener()
    await wait(COALESCE_MS + 50)
    expect(reads).toHaveLength(2)
    expect(listeners.size).toBe(0)
    stop()
  })

  test("a tab that stays hidden keeps waiting", async () => {
    const client = new QueryClient()
    doc.hidden = false
    const { reads, stop } = mount(client, false)
    await wait(20)

    doc.hidden = true
    scheduleInvalidation(client, [members])
    await wait(COALESCE_MS + 50)
    for (const listener of listeners) listener()
    await wait(COALESCE_MS + 50)
    expect(reads).toHaveLength(1)
    stop()
  })

  test("a query that reads again on focus waits for the focus, not for us", async () => {
    const client = new QueryClient()
    doc.hidden = false
    const { reads, stop } = mount(client, true)
    await wait(20)

    doc.hidden = true
    scheduleInvalidation(client, [members])
    await wait(COALESCE_MS + 50)
    expect(client.getQueryState(members)?.isInvalidated).toBe(true)
    expect(reads).toHaveLength(1)
    expect(listeners.size).toBe(0)
    stop()
  })

  test("the ids a hidden tab was told are kept until it is shown", async () => {
    const client = new QueryClient()
    doc.hidden = false
    const { reads, stop } = mount(client, false)
    await wait(20)

    doc.hidden = true
    scheduleInvalidation(client, [members], null, ["m9"])
    scheduleInvalidation(client, [members], null, ["m1"])
    await wait(COALESCE_MS + 50)
    expect(reads).toHaveLength(1)

    doc.hidden = false
    for (const listener of listeners) listener()
    await wait(COALESCE_MS + 50)
    expect(reads).toHaveLength(2)
    stop()
  })
})
