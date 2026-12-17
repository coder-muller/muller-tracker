import type { authClient as AuthClient } from "@/lib/auth/client"

type Client = typeof AuthClient

let loading: Promise<Client> | undefined

/**
 * The better-auth client is a chunk of its own (about 64 KiB): the app shell
 * must not wait for it, since nothing on first paint calls it. It loads after
 * first paint (`preloadAuthClient`) or on the first call, whichever is first.
 */
function loadAuthClient(): Promise<Client> {
  loading ??= import("@/lib/auth/client").then((module) => module.authClient)
  // A failed load (offline) must be retried by the next call, not cached.
  loading.catch(() => {
    loading = undefined
  })
  return loading
}

export function preloadAuthClient(): void {
  void loadAuthClient().catch(() => undefined)
}

function member(target: unknown, key: string): unknown {
  if (target === null) return undefined
  if (typeof target !== "object" && typeof target !== "function") {
    return undefined
  }
  return Reflect.get(target, key)
}

/** A call on the client by path (`organization.setActive`), made once loaded. */
function lazyAt(path: readonly string[]): unknown {
  return new Proxy(function lazyCall() {}, {
    get(_target, key) {
      // Not thenable: `await authClient.x` must not wait on a `then` method.
      if (typeof key !== "string" || key === "then") return undefined
      return lazyAt([...path, key])
    },
    apply(_target, _this, args: unknown[]) {
      return loadAuthClient().then((client) => {
        let owner: unknown = client
        for (const key of path.slice(0, -1)) owner = member(owner, key)
        const method = member(owner, path[path.length - 1] ?? "")
        if (typeof method !== "function") {
          throw new TypeError(`authClient.${path.join(".")} is not a function`)
        }
        return Reflect.apply(method, owner, args)
      })
    },
  })
}

/**
 * The same API as `authClient` for its calls (every one returns a promise),
 * without importing it: use it where the module is on the shell's path.
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a proxy forwarding every call to the real client
export const authClient = lazyAt([]) as Client
