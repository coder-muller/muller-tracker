import type { AuditPage, AuditSnapshot } from "api/audit-shared"
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query"

import { api, unwrap } from "@/lib/api"
import type { AuditSearch } from "@/lib/audit/search"
import { workspaceRequest } from "@/lib/workspaces/request"
import { queryKeys } from "@/lib/query-keys"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

/**
 * The audit log, newest first, one page at a time (`nextCursor` is opaque).
 * Changing a filter keeps the old list on screen (`isPlaceholderData`) until
 * the new one lands, so the screen dims instead of flashing a skeleton.
 *
 * Always stale: the tab that makes a change does not hear its own realtime
 * signal, so a visit has to ask again to see what that tab just did.
 */
export function useAuditLog(filters: AuditSearch) {
  const workspaceId = useActiveWorkspaceId()

  return useInfiniteQuery({
    queryKey: queryKeys.auditLog(workspaceId, filters),
    queryFn: ({ pageParam, signal }): Promise<AuditPage> =>
      unwrap(
        api.api.workspaces.audit.$get(
          {
            query: {
              ...(filters.risk ? { risk: filters.risk } : {}),
              ...(filters.domain ? { domain: filters.domain } : {}),
              ...(filters.actor ? { actorId: filters.actor } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
          workspaceRequest(workspaceId, signal)
        )
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
    staleTime: 0,
    enabled: workspaceId !== null,
  })
}

/**
 * The data snapshot of one audit entry. Lazy (`enabled` is the caller's
 * "opened" flag) and cached for good: a snapshot never changes once written.
 */
export function useAuditSnapshot(entryId: string, enabled: boolean) {
  const workspaceId = useActiveWorkspaceId()

  return useQuery({
    queryKey: queryKeys.auditSnapshot(workspaceId, entryId),
    queryFn: ({ signal }): Promise<AuditSnapshot> =>
      unwrap(
        api.api.workspaces.audit[":entryId"].snapshot.$get(
          { param: { entryId } },
          workspaceRequest(workspaceId, signal)
        )
      ),
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    enabled: enabled && workspaceId !== null,
  })
}
