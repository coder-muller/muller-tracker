import {
  getActiveWorkspaceId,
  getSession,
  invalidateSession,
  SessionUnavailableError,
  type SessionData,
} from "@/lib/auth/session"

/**
 * Plain `fetch`, like the session itself: the route guards run in the entry
 * chunk, which must not pull in the auth client or the query layer.
 *
 * A failed call throws: an empty list is the only answer that means "no
 * workspace", and a member must never land on onboarding because of a hiccup.
 */
async function listMyWorkspaceIds(): Promise<string[]> {
  let response: Response
  try {
    response = await fetch("/api/auth/organization/list", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
  } catch {
    throw new SessionUnavailableError()
  }
  if (!response.ok) throw new SessionUnavailableError()

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new SessionUnavailableError()
  }
  if (!Array.isArray(body)) throw new SessionUnavailableError()

  return body.flatMap((item: unknown) =>
    typeof item === "object" &&
    item !== null &&
    "id" in item &&
    typeof item.id === "string"
      ? [item.id]
      : []
  )
}

async function activateWorkspace(workspaceId: string): Promise<void> {
  let response: Response
  try {
    response = await fetch("/api/auth/organization/set-active", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ organizationId: workspaceId }),
    })
  } catch {
    throw new SessionUnavailableError()
  }
  if (!response.ok) throw new SessionUnavailableError()
}

export type WorkspaceGate = {
  session: SessionData
  /** False: no active workspace and no membership, so the user must onboard. */
  hasWorkspace: boolean
}

/**
 * Decides whether the signed-in user can use the app shell. A session with an
 * active workspace passes untouched (no request). Without one, a user who still
 * belongs to workspaces (they left or lost the active one) gets the first
 * activated, so they never land on onboarding with a workspace waiting; a user
 * with a confirmed empty list goes to onboarding. Any failed request throws.
 *
 * `preload` (hover or focus on a link) only reads: activating a workspace is a
 * write and waits for the real navigation.
 */
export async function resolveWorkspaceGate(
  session: SessionData,
  options: { preload?: boolean } = {}
): Promise<WorkspaceGate> {
  if (getActiveWorkspaceId(session)) return { session, hasWorkspace: true }

  const [first] = await listMyWorkspaceIds()
  if (!first) return { session, hasWorkspace: false }

  if (options.preload) return { session, hasWorkspace: true }

  await activateWorkspace(first)

  invalidateSession()
  return { session: (await getSession()) ?? session, hasWorkspace: true }
}
