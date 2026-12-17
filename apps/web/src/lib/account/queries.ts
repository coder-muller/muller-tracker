import { useQuery } from "@tanstack/react-query"
import { useMatch } from "@tanstack/react-router"

import { api, unwrap, unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/client"
import { queryKeys } from "@/lib/query-keys"
import type { OwnedWorkspace } from "@/lib/workspaces/types"

/** My open sessions, this device first, each flagged with `isCurrent`. */
export function useSessions() {
  const currentId = useMatch({
    from: "/_authed",
    shouldThrow: false,
    select: (match) => match.context.session.session.id,
  })

  return useQuery({
    queryKey: queryKeys.sessions,
    queryFn: () => unwrapAuth(authClient.listSessions()),
    select: (sessions) =>
      sessions
        .map((session) => ({ ...session, isCurrent: session.id === currentId }))
        .toSorted((a, b) => Number(b.isCurrent) - Number(a.isCurrent)),
  })
}

/** Workspaces I own, with who could take each over: the delete-account plan. */
export function useOwnedWorkspaces() {
  return useQuery({
    queryKey: queryKeys.ownedWorkspaces,
    queryFn: async (): Promise<OwnedWorkspace[]> =>
      (await unwrap(api.api.account["owned-workspaces"].$get())).workspaces,
  })
}
