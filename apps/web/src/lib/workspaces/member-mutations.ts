import { useCallback, useEffect, useRef, useState } from "react"
import {
  hashKey,
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"
import type { AccessPresetKey, MemberAccess } from "api/workspaces-shared"

import { api, apiErrorMessage, unwrap, unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/client"
import { queryKeys } from "@/lib/query-keys"
import { useRefreshWorkspaces } from "@/lib/workspaces/refresh"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"
import type {
  MemberProjects,
  ConfirmationProof,
  TransferAfter,
  InviteResult,
  WorkspaceMembers,
} from "@/lib/workspaces/types"

/** An invitation changes only the members query (it carries the invitations). */
function useInvalidateInvitations() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()

  return () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.members(workspaceId) })
}

/** What a membership change refreshes: the list and my rights. */
function useInvalidateMembers() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()

  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.members(workspaceId),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.current(workspaceId),
      }),
    ])
}

/**
 * Invites up to MAX_INVITE_EMAILS e-mails with one starting access (a preset).
 * Resolves with one result per e-mail (`invited`, `already_member`,
 * `already_invited`, `invalid`): a partial success is still a resolved call.
 */
export function useInviteMembers() {
  const invalidate = useInvalidateInvitations()

  return useMutation({
    mutationFn: async (input: {
      emails: string[]
      preset: AccessPresetKey
    }): Promise<InviteResult[]> => {
      const { results } = await unwrap(
        api.api.workspaces.invitations.$post({ json: input })
      )
      return results
    },
    onSuccess: () => invalidate(),
  })
}

/** Renews the expiry and sends the e-mail again. */
export function useResendInvitation() {
  const invalidate = useInvalidateInvitations()

  return useMutation({
    mutationFn: (input: { invitationId: string }) =>
      unwrap(
        api.api.workspaces.invitations[":id"].resend.$post({
          param: { id: input.invitationId },
        })
      ),
    onSuccess: () => invalidate(),
  })
}

export function useCancelInvitation() {
  const invalidate = useInvalidateInvitations()

  return useMutation({
    mutationFn: (input: { invitationId: string }) =>
      unwrap(
        api.api.workspaces.invitations[":id"].$delete({
          param: { id: input.invitationId },
        })
      ),
    onSuccess: () => invalidate(),
  })
}

export function useRemoveMember() {
  const invalidate = useInvalidateMembers()

  return useMutation({
    mutationFn: (input: { memberId: string }) =>
      unwrap(
        api.api.workspaces.members[":memberId"].$delete({
          param: { memberId: input.memberId },
        })
      ),
    onSuccess: () => invalidate(),
  })
}

type SaveChain = {
  /** The last access the server confirmed: where a failure rolls back to. */
  confirmed: MemberAccess
  /** The newest wanted access, not sent yet. */
  queued: MemberAccess | null
  /** The newest access shown: what a refetch landing mid-chain must keep. */
  wanted: MemberAccess
  running: boolean
}

function sameAccess(a: MemberAccess | null, b: MemberAccess): boolean {
  return a !== null && JSON.stringify(a) === JSON.stringify(b)
}

/** Shows `access` for one member in the members cache. */
function showAccess(
  queryClient: QueryClient,
  key: readonly unknown[],
  memberId: string,
  access: MemberAccess
) {
  queryClient.setQueryData<WorkspaceMembers>(key, (data) =>
    data
      ? {
          ...data,
          members: data.members.map((member) =>
            member.id === memberId ? { ...member, access } : member
          ),
        }
      : data
  )
}

/**
 * Changes save the moment they are made. `update` shows the new access at
 * once (the members cache), then sends it. Saves of one member go out one at
 * a time and only the newest wanted state is sent after one in flight, so
 * rapid toggles never race and the last one wins. A failure rolls the member
 * back to the last confirmed access and says why.
 *
 * `savedVersion(memberId)` counts the saves that succeeded: it drives the
 * "Salvo" indicator.
 */
export function useUpdateMemberAccess() {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const chains = useRef(new Map<string, SaveChain>())
  const [saved, setSaved] = useState<Record<string, number>>({})

  // A refetch (focus, realtime) can land while a save is in flight and bring
  // back the access from before it. While a chain runs, its newest wanted
  // access is put back over whatever arrived, so the next change is computed
  // from what the person sees and nothing they did is lost.
  useEffect(() => {
    const key = queryKeys.members(workspaceId)
    const hash = hashKey(key)
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success") return
      if (event.query.queryHash !== hash || chains.current.size === 0) return
      const data = queryClient.getQueryData<WorkspaceMembers>(key)
      for (const [memberId, chain] of chains.current) {
        const shown = data?.members.find((member) => member.id === memberId)
        // Compared by value: structural sharing may keep the cached object
        // when it equals what is wanted, and putting it back is itself a
        // cache update, so a reference check would loop.
        if (shown && !sameAccess(shown.access, chain.wanted)) {
          showAccess(queryClient, key, memberId, chain.wanted)
        }
      }
    })
  }, [queryClient, workspaceId])

  const update = useCallback(
    async (memberId: string, next: MemberAccess) => {
      const key = queryKeys.members(workspaceId)

      function show(access: MemberAccess) {
        showAccess(queryClient, key, memberId, access)
      }

      async function drain(chain: SaveChain) {
        chain.running = true
        try {
          while (chain.queued) {
            const sending = chain.queued
            chain.queued = null
            try {
              // Saves of one member must go out one after another.
              // oxlint-disable-next-line no-await-in-loop
              await unwrap(
                api.api.workspaces.members[":memberId"].access.$put({
                  param: { memberId },
                  json: {
                    permissions: sending.permissions,
                  },
                })
              )
              chain.confirmed = sending
            } catch (error) {
              chain.queued = null
              chain.wanted = chain.confirmed
              show(chain.confirmed)
              const message = apiErrorMessage(
                error,
                "Não foi possível salvar o acesso. Tente novamente."
              )
              if (message) toast.error(message)
              return
            }
          }
          setSaved((current) => ({
            ...current,
            [memberId]: (current[memberId] ?? 0) + 1,
          }))
        } finally {
          chain.running = false
          chains.current.delete(memberId)
          // The server may have sanitized what was sent: read it back.
          void queryClient.invalidateQueries({ queryKey: key })
        }
      }

      // A refetch landing now would overwrite the new state with the old one.
      // Everything after this await is synchronous, so saves queue in order.
      await queryClient.cancelQueries({ queryKey: key })

      let chain = chains.current.get(memberId)
      if (!chain) {
        const current = queryClient
          .getQueryData<WorkspaceMembers>(key)
          ?.members.find((member) => member.id === memberId)?.access
        if (!current) return
        chain = {
          confirmed: current,
          queued: null,
          wanted: current,
          running: false,
        }
        chains.current.set(memberId, chain)
      }

      chain.wanted = next
      show(next)
      chain.queued = next
      if (!chain.running) void drain(chain)
    },
    [queryClient, workspaceId]
  )

  const savedVersion = useCallback(
    (memberId: string) => saved[memberId] ?? 0,
    [saved]
  )

  return { update, savedVersion }
}

/**
 * Hands the active workspace to another member, after the e-mailed code or a
 * passkey. `after` says what happens to me: keep full access, or leave.
 */
export function useTransferOwnership() {
  const refresh = useRefreshWorkspaces()

  return useMutation({
    mutationFn: async (
      input: {
        memberId: string
        after: TransferAfter
      } & ConfirmationProof
    ) => {
      const result = await unwrap(
        api.api.workspaces["transfer-ownership"].$post({ json: input })
      )
      // The transfer is done on the server: refresh whatever happens next.
      try {
        // Left: the active workspace is gone from my list, move to the next one.
        if (result.left) {
          await unwrapAuth(
            authClient.organization.setActive({
              organizationId: result.nextWorkspaceId,
            })
          )
        }
      } catch {
        // The transfer is done: a failed switch must not read as a failed
        // transfer. The refresh below and the workspace guards recover.
      } finally {
        await refresh()
      }
      return result
    },
  })
}

/**
 * Which projects one member sees. The change shows at once and saves in the
 * background (saves of one member take turns, so the last one wins); a failure
 * puts back what the server last confirmed and says why.
 */
export function useUpdateMemberProjects(memberId: string) {
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const key = queryKeys.members(workspaceId)
  const scopeId = `member-projects:${memberId}`

  function show(projects: MemberProjects) {
    queryClient.setQueryData<WorkspaceMembers>(key, (data) =>
      data
        ? {
            ...data,
            members: data.members.map((member) =>
              member.id === memberId ? { ...member, projects } : member
            ),
          }
        : data
    )
  }

  return useMutation({
    scope: { id: scopeId },
    mutationFn: (next: MemberProjects) =>
      unwrap(
        api.api.workspaces.members[":memberId"].projects.$put({
          param: { memberId },
          json: next,
        })
      ),
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient
        .getQueryData<WorkspaceMembers>(key)
        ?.members.find((member) => member.id === memberId)?.projects
      show(next)
      return { previous }
    },
    onError: (error, _next, context) => {
      if (context?.previous) show(context.previous)
      const message = apiErrorMessage(
        error,
        "Não foi possível salvar o acesso a projetos. Tente novamente."
      )
      if (message) toast.error(message)
    },
    // Only the last save of the chain reads the list back, so a refetch never
    // lands over a change still waiting to be sent.
    onSettled: () => {
      // (This one still counts as running while its own settle callback runs.)
      const pending = queryClient.isMutating({
        predicate: (mutation) => mutation.options.scope?.id === scopeId,
      })
      if (pending <= 1) {
        void queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
}
