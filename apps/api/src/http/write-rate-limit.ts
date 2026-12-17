import { createMiddleware } from "hono/factory"

import { auth } from "../auth/server"

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

export type WriteRateLimitOptions = {
  /** Writes one user may make inside the window. */
  max: number
  windowMs: number
  /** Users tracked at once; the least recently active go first beyond it. */
  maxKeys: number
  now: () => number
}

const DEFAULTS: WriteRateLimitOptions = {
  max: 120,
  windowMs: 60_000,
  maxKeys: 10_000,
  now: () => Date.now(),
}

export type WriteRateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number }

/**
 * Sliding window log per key, in memory. Memory stays bounded twice over:
 * a key holds at most `max` timestamps, and the map holds at most `maxKeys`
 * keys (expired ones are swept first, then the oldest by insertion order).
 * Per process: with several instances the real cap is `max` times that.
 */
export function createWriteRateLimiter(
  overrides: Partial<WriteRateLimitOptions> = {}
) {
  const options = { ...DEFAULTS, ...overrides }
  const hits = new Map<string, number[]>()
  let lastSweep = options.now()

  function sweep(now: number) {
    lastSweep = now
    for (const [key, times] of hits) {
      const newest = times.at(-1)
      if (newest === undefined || newest <= now - options.windowMs) {
        hits.delete(key)
      }
    }
  }

  return {
    check(key: string): WriteRateLimitResult {
      const now = options.now()
      if (now - lastSweep >= options.windowMs) sweep(now)

      const recent = (hits.get(key) ?? []).filter(
        (at) => at > now - options.windowMs
      )
      if (recent.length >= options.max) {
        hits.set(key, recent)
        const oldest = recent[0] ?? now
        const retryAfterMs = oldest + options.windowMs - now
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        }
      }

      recent.push(now)
      // Re-inserting moves the key to the back, so the front is the idlest.
      hits.delete(key)
      hits.set(key, recent)

      if (hits.size > options.maxKeys) {
        sweep(now)
        for (const oldKey of hits.keys()) {
          if (hits.size <= options.maxKeys) break
          hits.delete(oldKey)
        }
      }
      return { allowed: true }
    },
    /** Keys currently tracked (for tests). */
    size: () => hits.size,
  }
}

type UserIdResolver = (headers: Headers) => Promise<string | undefined>

async function sessionUserId(headers: Headers) {
  // No refresh: the Set-Cookie of a refresh would be dropped here, leaving
  // the browser cookie to expire before the extended server session.
  const result = await auth.api.getSession({
    headers,
    query: { disableRefresh: true },
  })
  return result?.user.id
}

/**
 * Caps mutating requests per signed-in user. better-auth's own limiter only
 * covers /api/auth/*, so without this a session could hammer the workspace and
 * account routes. Requests without a session pass through: the route's
 * `requireSession` answers them 401, and they cost the database nothing.
 *
 * The user is resolved here with one extra session lookup, on writes only
 * (reads are never limited): the routers resolve it themselves later and
 * share no context with a middleware mounted ahead of them.
 */
export function writeRateLimit(
  limiter = createWriteRateLimiter(),
  resolveUserId: UserIdResolver = sessionUserId
) {
  return createMiddleware(async (c, next) => {
    if (!WRITE_METHODS.has(c.req.method)) return next()

    const userId = await resolveUserId(c.req.raw.headers)
    if (!userId) return next()

    const result = limiter.check(userId)
    if (result.allowed) return next()

    return c.json({ message: "Too Many Requests", code: "RATE_LIMITED" }, 429, {
      "Retry-After": String(result.retryAfterSeconds),
    })
  })
}
