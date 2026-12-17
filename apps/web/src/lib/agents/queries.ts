import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { api, unwrap } from "@/lib/api"
import type { AgentAvatar } from "api/tasks-shared"

import { queryKeys } from "@/lib/query-keys"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

const keys = api.api.workspaces.agents.keys

/** The agent keys of this workspace (the plain key is never in the list). */
export function useAgentKeys() {
  const workspaceId = useActiveWorkspaceId()
  return useQuery({
    queryKey: queryKeys.agentKeys(workspaceId),
    queryFn: async () => (await unwrap(keys.$get())).keys,
    enabled: workspaceId !== null,
  })
}

/** The whole key comes back once, in this answer only. */
export function useCreateAgentKey() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: async (input: { name: string; avatar?: AgentAvatar }) =>
      (await unwrap(keys.$post({ json: input }))).key,
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.agentKeys(workspaceId),
      }),
  })
}

export function useRevokeAgentKey() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: (id: string) => unwrap(keys[":id"].$delete({ param: { id } })),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.agentKeys(workspaceId),
      }),
  })
}

/** Renames an agent or changes how it looks. */
export function useUpdateAgentKey() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  return useMutation({
    mutationFn: ({
      id,
      ...json
    }: {
      id: string
      name?: string
      avatar?: AgentAvatar
    }) => unwrap(keys[":id"].$patch({ param: { id }, json })),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.agentKeys(workspaceId),
      }),
  })
}
