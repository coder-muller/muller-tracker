import { useMatch } from "@tanstack/react-router"

import { getActiveWorkspaceId } from "@/lib/auth/session"

/**
 * The active workspace id from the session in the router context, or null (no
 * workspace yet, or on a public page such as /invite). It changes when a workspace
 * is switched, created or left, because those hooks re-run the route guards.
 */
export function useActiveWorkspaceId(): string | null {
  const id = useMatch({
    from: "/_authed",
    shouldThrow: false,
    select: (match) => getActiveWorkspaceId(match.context.session),
  })

  return id ?? null
}
