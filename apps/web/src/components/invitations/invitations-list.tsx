import { useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { useNavigate } from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import { IconMailOpened } from "@tabler/icons-react"
import { toast } from "@/lib/toast"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { EmptyState } from "@/components/workspaces/empty-state"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { apiErrorMessage } from "@/lib/api"
import { queryKeys } from "@/lib/query-keys"
import { useMyInvitations } from "@/lib/workspaces/queries"
import {
  isPendingInvitation,
  withArrivals,
} from "@/lib/workspaces/pending-invitations"
import { PRESET_LABEL } from "@/lib/workspaces/member-access"
import type { MyInvitation } from "@/lib/workspaces/types"
import {
  useAcceptInvitation,
  useRejectInvitation,
  useSetActiveWorkspace,
} from "@/lib/workspaces/workspace-mutations"

const DAY = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" })

type Outcome = "accepted" | "rejected"

/**
 * My invitations, answered in place. The list is frozen when the page opens,
 * so an answered row stays where it is (turning into "Você entrou" with an
 * "Abrir workspace" button) instead of jumping out from under the pointer.
 */
export function InvitationsList() {
  const query = useMyInvitations()
  const [frozen, setFrozen] = useState<MyInvitation[] | null>(
    () => query.data ?? null
  )
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const statusRefs = useRef(new Map<string, HTMLSpanElement>())
  const accept = useAcceptInvitation()
  const reject = useRejectInvitation()
  const open = useSetActiveWorkspace()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // The clock expiry is checked against. It ticks once a minute, so an
  // invitation that runs out while the page is open leaves on its own.
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // Take the first answer as the list. Later refetches do not reshuffle it: an
  // invitation that arrives while the page is open joins the top, and one the
  // server drops (revoked, expired) leaves unless it was answered here.
  if (query.data) {
    const next = withArrivals(
      frozen,
      query.data,
      (id) => outcomes[id] !== undefined || id === busy
    )
    if (next !== frozen) setFrozen([...next])
  }

  async function answer(invitation: MyInvitation, outcome: Outcome) {
    setBusy(invitation.id)
    try {
      if (outcome === "accepted") {
        await accept.mutateAsync({ invitationId: invitation.id })
      } else {
        await reject.mutateAsync({ invitationId: invitation.id })
      }
      // The answered row swaps its buttons out, so move focus to its status
      // text before the buttons (and the focus on them) go away.
      flushSync(() => {
        setOutcomes((current) => ({ ...current, [invitation.id]: outcome }))
      })
      statusRefs.current.get(invitation.id)?.focus()
      // The invite page behind the e-mailed link now says something else.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.invitation(invitation.id),
      })
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          outcome === "accepted"
            ? "Não foi possível aceitar o convite. Tente novamente."
            : "Não foi possível recusar o convite. Tente novamente."
        )
      )
    } finally {
      setBusy(null)
    }
  }

  async function openWorkspace(invitation: MyInvitation) {
    setBusy(invitation.id)
    try {
      await open.mutateAsync({ workspaceId: invitation.workspace.id })
      await navigate({ to: "/inbox" })
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível abrir o workspace. Tente novamente."
        )
      )
      setBusy(null)
    }
  }

  if (query.isError && frozen === null) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-sm text-muted-foreground">
          Não foi possível carregar seus convites.
        </p>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Tentar de novo
        </Button>
      </div>
    )
  }

  if (frozen === null) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    )
  }

  // An unanswered invitation that has expired while the page is open is hidden
  // once the clock below catches up; the answered ones stay until the page is left.
  const visible = frozen.filter(
    (invitation) =>
      outcomes[invitation.id] !== undefined ||
      isPendingInvitation(invitation, now)
  )

  if (visible.length === 0) {
    return (
      <EmptyState
        icon={IconMailOpened}
        title="Nenhum convite pendente"
        description="Quando alguém convidar você para um workspace, o convite aparece aqui."
      />
    )
  }

  return (
    // One card of rows, like the rest of the settings, so the invitations
    // stand off the page instead of sitting on it.
    <ul className="divide-y overflow-hidden rounded-xl border bg-card text-card-foreground">
      {visible.map((invitation) => {
        const outcome = outcomes[invitation.id]
        const isBusy = busy === invitation.id

        return (
          <li
            key={invitation.id}
            className="flex flex-wrap items-center gap-x-3.5 gap-y-3 px-4 py-4 sm:px-5"
          >
            <WorkspaceLogo
              name={invitation.workspace.name}
              logo={invitation.workspace.logo}
              mark={invitation.workspace.mark}
              size="lg"
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">
                {invitation.workspace.name}
              </span>
              <span
                ref={(element) => {
                  if (element) statusRefs.current.set(invitation.id, element)
                  else statusRefs.current.delete(invitation.id)
                }}
                tabIndex={-1}
                className="truncate text-xs text-muted-foreground outline-none"
              >
                {outcome === "accepted"
                  ? "Você entrou neste workspace."
                  : outcome === "rejected"
                    ? "Convite recusado."
                    : `${PRESET_LABEL[invitation.preset]} · de ${invitation.inviterName}`}
              </span>
              {outcome === undefined ? (
                // Its own line and never cut, so a long inviter name cannot hide
                // the date on a narrow screen.
                <span className="text-xs whitespace-nowrap text-muted-foreground">
                  expira em {DAY.format(new Date(invitation.expiresAt))}
                </span>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2 max-sm:w-full">
              {outcome === "accepted" ? (
                <Button
                  size="sm"
                  className="max-md:h-11 max-sm:flex-1"
                  disabled={isBusy}
                  aria-label={`Abrir workspace ${invitation.workspace.name}`}
                  onClick={() => void openWorkspace(invitation)}
                >
                  Abrir workspace
                </Button>
              ) : outcome === "rejected" ? null : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="max-md:h-11 max-sm:flex-1"
                    disabled={isBusy}
                    aria-label={`Recusar convite para ${invitation.workspace.name}`}
                    onClick={() => void answer(invitation, "rejected")}
                  >
                    Recusar
                  </Button>
                  <Button
                    size="sm"
                    className="max-md:h-11 max-sm:flex-1"
                    disabled={isBusy}
                    aria-label={`Aceitar convite para ${invitation.workspace.name}`}
                    onClick={() => void answer(invitation, "accepted")}
                  >
                    Aceitar
                  </Button>
                </>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
