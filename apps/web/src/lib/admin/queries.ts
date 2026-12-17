import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import type { BanDuration } from "api/admin-shared"

import { api, unwrap } from "@/lib/api"
import { queryKeys } from "@/lib/query-keys"
import type { ConfirmationProof } from "@/lib/workspaces/types"

type UsersPage = Awaited<ReturnType<typeof fetchUsers>>
export type AdminUser = UsersPage["users"][number]

function fetchUsers(q: string, offset: number, signal: AbortSignal) {
  return unwrap(
    api.api.admin.users.$get(
      {
        query: {
          ...(q ? { q } : {}),
          ...(offset > 0 ? { offset } : {}),
        },
      },
      { init: { signal } }
    )
  )
}

/**
 * The accounts, newest first, one page at a time. A new search keeps the
 * old list on screen (`isPlaceholderData`) until its answer lands, so the
 * list dims instead of flashing a skeleton on every keystroke.
 */
export function useAdminUsers(q: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.adminUserSearch(q),
    queryFn: ({ pageParam, signal }) => fetchUsers(q, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset,
    placeholderData: keepPreviousData,
    staleTime: 0,
  })
}

/**
 * Every action refetches the list afterwards: the server decides what a row
 * now says (the ban's end date, the sessions left), not the client.
 */
function useAdminMutation<Input, Output>(
  run: (input: Input) => Promise<Output>
) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSettled: () =>
      client.invalidateQueries({ queryKey: queryKeys.adminUsers }),
  })
}

export function useBanUser() {
  return useAdminMutation(
    (
      input: {
        userId: string
        reason: string
        duration: BanDuration
      } & ConfirmationProof
    ) => {
      const { userId, ...json } = input
      return unwrap(
        api.api.admin.users[":id"].ban.$post({ param: { id: userId }, json })
      )
    }
  )
}

export function useUnbanUser() {
  return useAdminMutation((input: { userId: string }) =>
    unwrap(
      api.api.admin.users[":id"].unban.$post({ param: { id: input.userId } })
    )
  )
}

export function useRevokeUserSessions() {
  return useAdminMutation((input: { userId: string } & ConfirmationProof) => {
    const { userId, ...json } = input
    return unwrap(
      api.api.admin.users[":id"]["revoke-sessions"].$post({
        param: { id: userId },
        json,
      })
    )
  })
}

export function useRemoveUser() {
  return useAdminMutation(
    (input: { userId: string; confirmName: string } & ConfirmationProof) => {
      const { userId, ...json } = input
      return unwrap(
        api.api.admin.users[":id"].$delete({ param: { id: userId }, json })
      )
    }
  )
}
