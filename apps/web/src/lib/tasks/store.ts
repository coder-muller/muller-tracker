import { useSyncExternalStore } from "react"

/**
 * A value outside React that screens read with `useStore`: the header's
 * button, a shortcut and the dialog all see the same draft with no provider
 * between them.
 */
export type Store<T> = {
  get: () => T
  set: (next: T | ((current: T) => T)) => void
  subscribe: (listener: () => void) => () => void
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next) => {
      // A store holds data, never a function: a function is an update.
      const resolved =
        typeof next === "function"
          ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            (next as (current: T) => T)(value)
          : next
      if (Object.is(resolved, value)) return
      value = resolved
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

/** What a person left in this browser; a blocked storage reads as nothing. */
export function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? undefined : (JSON.parse(raw) as unknown)
  } catch {
    return undefined
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private window or full storage: the convenience is simply not kept.
  }
}
