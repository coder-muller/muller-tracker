import { afterEach, beforeEach, describe, expect, test } from "bun:test"

type Win = {
  requestIdleCallback: (task: () => void) => number
  cancelIdleCallback: (handle: number) => void
  setTimeout: (task: () => void, ms: number) => number
}

let scheduled: (() => void)[]

beforeEach(() => {
  scheduled = []
  const fake: Win = {
    requestIdleCallback: (task) => scheduled.push(task),
    cancelIdleCallback: () => {},
    setTimeout: () => 0,
  }
  Object.assign(globalThis, { window: fake })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window")
})

// A fresh module per test: the "ready" flag is module state.
const isIdleModule = (value: unknown): value is typeof import("./idle") =>
  typeof value === "object" &&
  value !== null &&
  "whenIdle" in value &&
  "markFirstScreenReady" in value

async function load(name: string): Promise<typeof import("./idle")> {
  const loaded: unknown = await import(`./idle.ts?${name}`)
  if (!isIdleModule(loaded)) throw new Error("idle module not found")
  return loaded
}

describe("whenIdle", () => {
  test("holds tasks until the first screen is ready", async () => {
    const { whenIdle, markFirstScreenReady } = await load("hold")
    let ran = 0
    whenIdle(() => ran++)
    expect(scheduled).toHaveLength(0)

    markFirstScreenReady()
    expect(scheduled).toHaveLength(1)
    scheduled[0]()
    expect(ran).toBe(1)
  })

  test("schedules at once after the first screen was ready", async () => {
    const { whenIdle, markFirstScreenReady } = await load("after")
    markFirstScreenReady()
    whenIdle(() => {})
    expect(scheduled).toHaveLength(1)
  })

  test("a cancelled task never starts", async () => {
    const { whenIdle, markFirstScreenReady } = await load("cancel")
    const cancel = whenIdle(() => {})
    cancel()
    markFirstScreenReady()
    expect(scheduled).toHaveLength(0)
  })
})
