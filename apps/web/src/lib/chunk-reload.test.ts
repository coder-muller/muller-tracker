import { describe, expect, test } from "bun:test"

import { isChunkLoadError, reloadOnChunkError } from "./chunk-reload"

const makeEnv = (stored?: string, throws = false) => {
  const store = new Map<string, string>()
  if (stored) store.set("chunk-reload-at", stored)
  const env = {
    now: () => 100_000,
    reloads: 0,
    reload() {
      env.reloads++
    },
    storage: {
      getItem: (key: string) => {
        if (throws) throw new Error("blocked")
        return store.get(key) ?? null
      },
      setItem: (key: string, value: string) => {
        if (throws) throw new Error("blocked")
        store.set(key, value)
      },
    },
  }
  return env
}

describe("chunk reload", () => {
  test.each([
    "Failed to fetch dynamically imported module: https://x/assets/a.js",
    "Importing a module script failed.",
    "error loading dynamically imported module: https://x/assets/a.js",
  ])(
    "a stale-chunk TypeError (%s) shown as 'check your connection' instead of reloading",
    (message) => {
      expect(isChunkLoadError(new TypeError(message))).toBe(true)
    }
  )

  test("an unrelated error triggering a reload would hide real bugs behind a refresh", () => {
    expect(isChunkLoadError(new TypeError("x is not a function"))).toBe(false)
    expect(isChunkLoadError(new Error("Network request failed"))).toBe(false)
    expect(
      isChunkLoadError("Failed to fetch dynamically imported module")
    ).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })

  test("a chunk error that does not reload leaves a tab on an outdated build", () => {
    const env = makeEnv()
    const error = new TypeError("Failed to fetch dynamically imported module")
    expect(reloadOnChunkError(error, env)).toBe(true)
    expect(env.reloads).toBe(1)
  })

  test("a reload that did not fix the chunk would loop forever", () => {
    const env = makeEnv("95000")
    const error = new TypeError("Failed to fetch dynamically imported module")
    expect(reloadOnChunkError(error, env)).toBe(false)
    expect(env.reloads).toBe(0)
  })

  test("a failure long after the last reload (a later deploy) is allowed to reload again", () => {
    const env = makeEnv("50000")
    const error = new TypeError("Failed to fetch dynamically imported module")
    expect(reloadOnChunkError(error, env)).toBe(true)
  })

  test("blocked storage, with no loop guard, would reload on every failure forever", () => {
    const env = makeEnv(undefined, true)
    const error = new TypeError("Failed to fetch dynamically imported module")
    expect(reloadOnChunkError(error, env)).toBe(false)
    expect(env.reloads).toBe(0)
  })

  test("a non-chunk error reloading the page would discard the person's work", () => {
    const env = makeEnv()
    expect(reloadOnChunkError(new Error("boom"), env)).toBe(false)
    expect(env.reloads).toBe(0)
  })
})
