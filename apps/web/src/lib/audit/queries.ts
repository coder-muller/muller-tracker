import type { AuditPage, AuditSnapshot } from "api/audit-shared"
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useEffect } from "react"

import { api, unwrap } from "@/lib/api"
import { fetchAuditPage } from "@/lib/audit/fetch"
import { catchUpAuditHead } from "@/lib/audit/head"
import type { AuditSearch } from "@/lib/audit/search"
import { workspaceRequest } from "@/lib/workspaces/request"
import { queryKeys } from "@/lib/query-keys"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

/**
 * The audit log, newest first, one page at a time (`nextCursor` is opaque).
 * Changing a filter keeps the old list on screen (`isPlaceholderData`) until
 * the new one lands, so the screen dims instead of flashing a skeleton.
 *
 * Never refetched as a whole: every page refetched would shift every cursor,
 * and an arrival only ever changes the top. Instead the first page is read
 * again (`catchUpAuditHead`: on every visit, because the tab that makes a
 * change does not hear its own realtime signal, and on every signal) and its
 * new rows are put above the pages already loaded.
 */
export function useAuditLog(filters: AuditSearch) {
  const workspaceId = useActiveWorkspaceId()
  const queryClient = useQueryClient()

  const query = useInfiniteQuery({
    queryKey: queryKeys.auditLog(workspaceId, filters),
    queryFn: ({ pageParam, signal }): Promise<AuditPage> =>
      fetchAuditPage(workspaceId ?? "", filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: workspaceId !== null,
  })

  // A list kept from an earlier visit may have missed rows: read the top again.
  useEffect(() => {
    if (workspaceId) void catchUpAuditHead(queryClient, workspaceId, filters)
  }, [workspaceId, filters, queryClient])

  return query
}

/** The agents that acted in the workspace, for the "who" filter. */
export function useAuditAgents() {
  const workspaceId = useActiveWorkspaceId()
  return useQuery({
    queryKey: queryKeys.auditAgents(workspaceId),
    queryFn: async () =>
      (
        await unwrap(
          api.api.workspaces.audit.agents.$get(
            {},
            workspaceRequest(workspaceId ?? "")
          )
        )
      ).agents,
    enabled: workspaceId !== null,
    staleTime: 30_000,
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
