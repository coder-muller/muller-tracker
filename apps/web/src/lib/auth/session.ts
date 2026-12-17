import type { authClient } from "@/lib/auth/client"

export type SessionData = typeof authClient.$Infer.Session

/** How long an answer is reused before the next navigation asks again. */
const MAX_AGE_MS = 30_000

type CacheEntry = {
  promise: Promise<SessionData | null>
  fetchedAt: number
}

let cached: CacheEntry | null = null

/** Drops `entry`, unless a newer request has already replaced it. */
function forget(entry: CacheEntry) {
  if (cached === entry) cached = null
}

/** A failed lookup (network, 5xx) is not "signed out": the guards must not act on it. */
export class SessionUnavailableError extends Error {
  constructor() {
    super("Session unavailable")
    this.name = "SessionUnavailableError"
  }
}

/** Signed out answers `null`; any other body must carry a user and a session. */
function isSessionData(value: unknown): value is SessionData {
  return (
    typeof value === "object" &&
    value !== null &&
    "user" in value &&
    typeof value.user === "object" &&
    value.user !== null &&
    "session" in value &&
    typeof value.session === "object" &&
    value.session !== null
  )
}

function hasExpired(session: SessionData) {
  // JSON carries the date as a string, whatever the inferred type says.
  return Date.parse(String(session.session.expiresAt)) <= Date.now()
}

/**
 * A plain fetch, not `authClient.getSession()`: the guards run on every page,
 * home included, and the better-auth client would otherwise ship in the entry
 * chunk. The client only loads with the screens that sign in or out.
 */
async function fetchSession(entry: CacheEntry): Promise<SessionData | null> {
  let response: Response
  try {
    response = await fetch("/api/auth/get-session", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
  } catch {
    forget(entry)
    throw new SessionUnavailableError()
  }

  // Signed out is an answer worth caching; a failed request is not, and must
  // never read as signed out (it would send people to sign-in).
  if (response.status === 401) return null
  if (!response.ok) {
    forget(entry)
    throw new SessionUnavailableError()
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    // Not JSON (a proxy's error page, a cut-off body) says nothing about
    // the session: never cache it as signed out.
    forget(entry)
    throw new SessionUnavailableError()
  }
  // Only a literal `null` is better-auth's "no session".
  if (body === null) return null
  if (!isSessionData(body)) {
    forget(entry)
    throw new SessionUnavailableError()
  }

  if (hasExpired(body)) {
    forget(entry)
    return null
  }

  return body
}

/**
 * The current session, or null when signed out. Throws
 * `SessionUnavailableError` when the answer could not be had. Concurrent callers (route guards, the home
 * page) share one request. The answer is reused for a short while, so a
 * sign-out in another tab or an expired session is noticed on the next
 * navigation after it, without a request on every click.
 */
export function getSession(): Promise<SessionData | null> {
  if (cached && Date.now() - cached.fetchedAt <= MAX_AGE_MS) {
    return cached.promise
  }

  const entry: CacheEntry = {
    promise: Promise.resolve(null),
    fetchedAt: Date.now(),
  }
  cached = entry
  entry.promise = fetchSession(entry)
  return entry.promise
}

/**
 * The workspace the session acts on, or null when the user has none (or the
 * session is not loaded). Everything workspace-scoped follows this id.
 */
export function getActiveWorkspaceId(
  session: SessionData | null | undefined
): string | null {
  const id: unknown = session?.session.activeOrganizationId
  return typeof id === "string" && id.length > 0 ? id : null
}

/** Forget the answer: call after signing in, signing out or verifying. */
export function invalidateSession() {
  cached = null
}
