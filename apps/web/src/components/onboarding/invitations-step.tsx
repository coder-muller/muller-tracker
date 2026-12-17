import { useState } from "react"
import { IconCheck } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { AuthTextButton } from "@/components/auth/auth-link"
import { OnboardingPane } from "@/components/onboarding/onboarding-stage"
import { useJoinWorkspace } from "@/components/onboarding/use-onboarding-actions"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import type { Mark } from "@/components/workspaces/workspace-mark"
import { apiErrorMessage } from "@/lib/api"
import { PRESET_LABEL } from "@/lib/workspaces/member-access"
import type { MyInvitation } from "@/lib/workspaces/types"

const EXPIRY = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
})

export function InvitationsSkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-busy>
      <div className="flex flex-col items-center gap-2">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-5 w-64" />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-[4.25rem] w-full rounded-xl" />
        <Skeleton className="h-[4.25rem] w-full rounded-xl" />
      </div>
    </div>
  )
}

/**
 * The invitations come first: someone invited somewhere usually wants to
 * join it, not to start a workspace of their own. Rows do not animate (the list
 * is short and opened once); the one that is answered shows its own spinner.
 */
export function InvitationsStep({
  invitations,
  onJoined,
  onCreateOwn,
}: {
  invitations: MyInvitation[]
  onJoined: (workspace: {
    name: string
    logo: string | null
    mark: Mark
  }) => void
  onCreateOwn: () => void
}) {
  const join = useJoinWorkspace()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<{ id: string; message: string } | null>(
    null
  )

  async function accept(invitation: MyInvitation) {
    setBusyId(invitation.id)
    setError(null)

    try {
      await join.mutateAsync({ invitationId: invitation.id })
    } catch (caught) {
      setBusyId(null)
      setError({
        id: invitation.id,
        message: apiErrorMessage(
          caught,
          "Não foi possível aceitar o convite. Tente novamente."
        ),
      })
      return
    }

    onJoined({
      name: invitation.workspace.name,
      logo: invitation.workspace.logo,
      mark: invitation.workspace.mark,
    })
  }

  return (
    <OnboardingPane
      title={
        invitations.length === 1
          ? "Você recebeu um convite"
          : "Você recebeu convites"
      }
      description={
        invitations.length === 1
          ? "Entre no workspace que está esperando por você."
          : "Escolha um workspace para entrar."
      }
    >
      <div className="flex flex-col gap-6">
        <ul className="flex flex-col gap-2">
          {invitations.map((invitation) => {
            const busy = busyId === invitation.id
            const failed = error?.id === invitation.id

            return (
              <li
                key={invitation.id}
                className="rounded-xl border bg-card p-3 text-card-foreground"
              >
                <div className="flex items-center gap-3">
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
                    {/* Wraps instead of truncating, so the expiry stays readable. */}
                    <span className="text-xs text-pretty text-muted-foreground">
                      {PRESET_LABEL[invitation.preset]}
                      <span aria-hidden> · </span>
                      <span className="sr-only">, </span>
                      de {invitation.inviterName}
                      <span aria-hidden> · </span>
                      <span className="sr-only">, </span>
                      expira em{" "}
                      <span className="font-mono tabular-nums">
                        {EXPIRY.format(new Date(invitation.expiresAt))}
                      </span>
                    </span>
                  </div>
                  <Button
                    size="sm"
                    className="shrink-0 max-md:h-11 max-md:px-4"
                    disabled={busyId !== null}
                    aria-busy={busy || undefined}
                    aria-label={`Aceitar convite para ${invitation.workspace.name}`}
                    onClick={() => void accept(invitation)}
                  >
                    {busy ? (
                      <Spinner role="presentation" aria-hidden />
                    ) : (
                      <IconCheck aria-hidden />
                    )}
                    Aceitar
                  </Button>
                </div>
                {failed ? (
                  <p
                    role="alert"
                    className="mt-2 animate-message-in text-xs text-destructive"
                  >
                    {error.message}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ul>

        <p className="text-center">
          <AuthTextButton disabled={busyId !== null} onClick={onCreateOwn}>
            Ou crie seu próprio workspace
          </AuthTextButton>
        </p>
      </div>
    </OnboardingPane>
  )
}
