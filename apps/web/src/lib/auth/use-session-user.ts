import { useMatch } from "@tanstack/react-router"

import type { SessionData } from "@/lib/auth/session"

/**
 * The signed-in user from the router context (null on public pages). It is
 * refreshed whenever a hook re-runs the guards, e.g. after a name change.
 */
export function useSessionUser(): SessionData["user"] | null {
  const user = useMatch({
    from: "/_authed",
    shouldThrow: false,
    select: (match) => match.context.session.user,
  })

  return user ?? null
}
