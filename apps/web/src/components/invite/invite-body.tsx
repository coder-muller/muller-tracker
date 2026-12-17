import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import {
  IconCircleX,
  IconClockOff,
  IconLinkOff,
  IconMailOpened,
  IconMailX,
  IconWifiOff,
  type Icon,
} from "@tabler/icons-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { AuthHeading } from "@/components/auth/auth-shell"
import { AuthTextButton } from "@/components/auth/auth-link"
import { OutlineButton, SubmitButton } from "@/components/auth/submit-button"
import { FormError } from "@/components/auth/text-field"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import type { Mark } from "@/components/workspaces/workspace-mark"
import { apiErrorMessage, unwrapAuth } from "@/lib/api"
import { PRESET_LABEL } from "@/lib/workspaces/member-access"
import { authClient } from "@/lib/auth/client"
import { invalidateSession } from "@/lib/auth/session"
import { queryKeys } from "@/lib/query-keys"
import {
  useAcceptInvitation,
  useRejectInvitation,
  useSetActiveWorkspace,
} from "@/lib/workspaces/workspace-mutations"
import type { InvitationPreview } from "@/lib/workspaces/types"

const EXPIRY = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
})

/** How long the confirmation stays before the app opens by itself. */
const HOLD_MS = 1400

type Props = {
  invitationId: string
  preview: InvitationPreview | undefined
  loading: boolean
  failed: boolean
  onRetry: () => void
  joinedName: string | null
  onJoined: (workspaceName: string) => void
  onOpenApp: () => void
}

/** A link that looks like the auth screens' full-width buttons. */
function LinkButton({
  variant = "default",
  children,
  render,
}: {
  variant?: "default" | "outline"
  children: ReactNode
  render: React.ReactElement
}) {
  return (
    <Button
      variant={variant}
      size="lg"
      className="h-11 w-full rounded-lg"
      nativeButton={false}
      render={render}
    >
      {children}
    </Button>
  )
}

/** The plain states: an icon, a title, a kind sentence and one next step. */
function Notice({
  icon: Glyph,
  title,
  description,
  children,
}: {
  icon: Icon
  title: string
  description: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col items-center gap-5">
        <span
          aria-hidden
          className="flex size-14 items-center justify-center rounded-xl border bg-card text-muted-foreground"
        >
          <Glyph className="size-6" stroke={1.5} />
        </span>
        <AuthHeading title={title} description={description} />
      </div>
      {children ? <div className="flex flex-col gap-3">{children}</div> : null}
    </div>
  )
}

function InviteSkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-busy>
      <div className="flex flex-col items-center gap-4">
        <Skeleton className="size-14 rounded-xl" />
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-8 w-40" />
      </div>
      <Skeleton className="h-[5.5rem] w-full rounded-xl" />
      <Skeleton className="h-11 w-full rounded-lg" />
    </div>
  )
}

function Home({ children = "Ir para o início" }: { children?: ReactNode }) {
  return (
    <LinkButton variant="outline" render={<Link to="/" />}>
      {children}
    </LinkButton>
  )
}

/** What the card says for the current state of the invitation. */
export function InviteBody({
  invitationId,
  preview,
  loading,
  failed,
  onRetry,
  joinedName,
  onJoined,
  onOpenApp,
}: Props) {
  // The accepted invitation no longer carries the workspace: keep what was seen.
  const [seen, setSeen] = useState(preview?.workspace)
  if (preview?.workspace && preview.workspace !== seen) {
    setSeen(preview.workspace)
  }

  if (joinedName) {
    return (
      <Joined
        name={joinedName}
        logo={seen?.logo}
        mark={seen?.mark}
        onContinue={onOpenApp}
      />
    )
  }

  if (loading) return <InviteSkeleton />

  if (failed || !preview) {
    return (
      <Notice
        icon={IconWifiOff}
        title="Não foi possível carregar o convite"
        description="Verifique sua conexão e tente de novo."
      >
        <SubmitButton onClick={onRetry}>Tentar de novo</SubmitButton>
      </Notice>
    )
  }

  const workspace = preview.workspace?.name
  const inviter = preview.inviterName

  switch (preview.status) {
    case "not_found":
      return (
        <Notice
          icon={IconLinkOff}
          title="Convite não encontrado"
          description="O link pode estar incompleto ou o convite foi removido. Peça um novo a quem convidou você."
        >
          <Home />
        </Notice>
      )
    case "expired":
      return (
        <Notice
          icon={IconClockOff}
          title="Este convite expirou"
          description={`Os convites valem por 7 dias. Peça a ${inviter ?? "quem convidou você"} para enviar outro${workspace ? ` para ${workspace}` : ""}.`}
        >
          <Home />
        </Notice>
      )
    case "canceled":
      return (
        <Notice
          icon={IconMailX}
          title="Este convite foi cancelado"
          description="Quem convidou você cancelou este convite. Se foi engano, peça um novo."
        >
          <Home />
        </Notice>
      )
    case "accepted":
      return (
        <Notice
          icon={IconMailOpened}
          title="Este convite já foi aceito"
          description={
            workspace
              ? `Você já pode abrir ${workspace}.`
              : "Você já pode abrir o workspace."
          }
        >
          <LinkButton render={<Link to="/inbox" />}>Abrir o app</LinkButton>
        </Notice>
      )
    case "rejected":
      return (
        <Notice
          icon={IconCircleX}
          title="Convite recusado"
          description="Este convite foi recusado. Para entrar no workspace, peça um novo convite."
        >
          <Home />
        </Notice>
      )
    default:
      return (
        <Pending
          invitationId={invitationId}
          preview={preview}
          onJoined={onJoined}
        />
      )
  }
}

function Pending({
  invitationId,
  preview,
  onJoined,
}: {
  invitationId: string
  preview: InvitationPreview
  onJoined: (workspaceName: string) => void
}) {
  const workspaceName = preview.workspace?.name ?? "um workspace"
  const next = `/invite/${invitationId}`
  const hint = preview.emailHint

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col items-center gap-5 text-center">
        <WorkspaceLogo
          name={workspaceName}
          logo={preview.workspace?.logo}
          mark={preview.workspace?.mark}
          size="xl"
        />
        <h1 className="flex flex-col gap-1">
          <span className="text-sm text-pretty [overflow-wrap:anywhere] text-muted-foreground sm:text-base">
            {preview.inviterName
              ? `${preview.inviterName} convidou você para`
              : "Você recebeu um convite para"}
          </span>
          <span className="text-2xl font-semibold text-balance [overflow-wrap:anywhere] sm:text-[1.75rem]">
            {workspaceName}
          </span>
        </h1>
      </div>

      <dl className="divide-y rounded-xl border bg-card text-sm">
        {preview.preset ? (
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-muted-foreground">Acesso</dt>
            <dd>
              <Badge variant="secondary">{PRESET_LABEL[preview.preset]}</Badge>
            </dd>
          </div>
        ) : null}
        {preview.expiresAt ? (
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-muted-foreground">Expira em</dt>
            <dd className="font-mono text-xs tabular-nums">
              {EXPIRY.format(new Date(preview.expiresAt))}
            </dd>
          </div>
        ) : null}
      </dl>

      {preview.forMe === null ? (
        <div className="flex flex-col gap-3">
          <LinkButton render={<Link to="/sign-in" search={{ next }} />}>
            Entrar para aceitar
          </LinkButton>
          <LinkButton
            variant="outline"
            render={<Link to="/sign-up" search={{ next }} />}
          >
            Criar conta
          </LinkButton>
          {hint ? (
            <p className="pt-1 text-center text-xs text-muted-foreground">
              Convite enviado para <span className="font-mono">{hint}</span>
            </p>
          ) : null}
        </div>
      ) : preview.forMe ? (
        <Answer
          invitationId={invitationId}
          workspaceName={workspaceName}
          onJoined={onJoined}
        />
      ) : (
        <WrongAccount invitationId={invitationId} hint={hint} />
      )}
    </div>
  )
}

/** Signed in as the invited address: accept, or decline after a confirmation. */
function Answer({
  invitationId,
  workspaceName,
  onJoined,
}: {
  invitationId: string
  workspaceName: string
  onJoined: (workspaceName: string) => void
}) {
  const queryClient = useQueryClient()
  // Activating right after refreshes once; accepting need not refresh too.
  const accept = useAcceptInvitation({ refresh: false })
  const activate = useSetActiveWorkspace()
  const reject = useRejectInvitation()
  const [accepting, setAccepting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set once the server accepted: a retry after a failed activation only
  // activates (accepting again would fail).
  const acceptedWorkspaceId = useRef<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [declineError, setDeclineError] = useState<string | null>(null)

  async function onAccept() {
    setAccepting(true)
    setError(null)

    try {
      if (acceptedWorkspaceId.current === null) {
        const { invitation } = await accept.mutateAsync({ invitationId })
        acceptedWorkspaceId.current = invitation.organizationId
      }
      // The server only activates the workspace when I had none.
      await activate.mutateAsync({ workspaceId: acceptedWorkspaceId.current })
    } catch (caught) {
      setAccepting(false)
      setError(
        apiErrorMessage(
          caught,
          "Não foi possível aceitar o convite. Tente novamente."
        )
      )
      return
    }

    // After the confirmation takes over, so the page does not flip to
    // "already accepted" while it is still activating.
    onJoined(workspaceName)
    void queryClient.invalidateQueries({
      queryKey: queryKeys.invitation(invitationId),
    })
    void queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations })
  }

  async function onDecline() {
    setDeclineError(null)

    try {
      await reject.mutateAsync({ invitationId })
    } catch (caught) {
      setDeclineError(
        apiErrorMessage(
          caught,
          "Não foi possível recusar o convite. Tente novamente."
        )
      )
      return
    }

    setConfirming(false)
    await queryClient.invalidateQueries({
      queryKey: queryKeys.invitation(invitationId),
    })
    void queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations })
  }

  return (
    <div className="flex flex-col gap-3">
      <FormError error={error ? { message: error } : undefined} />
      <SubmitButton pending={accepting} onClick={() => void onAccept()}>
        Aceitar convite
      </SubmitButton>
      <OutlineButton
        disabled={accepting}
        onClick={() => {
          setDeclineError(null)
          setConfirming(true)
        }}
      >
        Recusar
      </OutlineButton>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Recusar este convite?</AlertDialogTitle>
            <AlertDialogDescription>
              Você não entrará em {workspaceName}. Para entrar depois, será
              preciso um novo convite.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <FormError
            error={declineError ? { message: declineError } : undefined}
          />
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={reject.isPending}
              size="lg"
              className="h-11 rounded-lg sm:h-10"
            >
              Voltar
            </AlertDialogCancel>
            <SubmitButton
              className="sm:h-10 sm:w-auto"
              pending={reject.isPending}
              onClick={() => void onDecline()}
            >
              Recusar convite
            </SubmitButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** Signed in with another address: say so, and offer the way out. */
function WrongAccount({
  invitationId,
  hint,
}: {
  invitationId: string
  hint: string | undefined
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function switchAccount() {
    setPending(true)
    setError(null)

    try {
      await unwrapAuth(authClient.signOut())
    } catch (caught) {
      setPending(false)
      setError(
        apiErrorMessage(caught, "Não foi possível sair. Tente novamente.")
      )
      return
    }

    invalidateSession()
    await queryClient.cancelQueries()
    queryClient.clear()
    await navigate({
      to: "/sign-in",
      search: { next: `/invite/${invitationId}` },
      replace: true,
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <output className="block rounded-lg bg-muted px-4 py-3 text-sm text-pretty text-muted-foreground">
        Este convite foi enviado para{" "}
        {hint ? (
          <span className="font-mono text-foreground">{hint}</span>
        ) : (
          "outro e-mail"
        )}
        , que não é o da conta em que você entrou.
      </output>
      <FormError error={error ? { message: error } : undefined} />
      <SubmitButton pending={pending} onClick={() => void switchAccount()}>
        Entrar com outra conta
      </SubmitButton>
      <p className="pt-1 text-center">
        <AuthTextButton onClick={() => void navigate({ to: "/inbox" })}>
          Voltar ao app
        </AuthTextButton>
      </p>
    </div>
  )
}

/** The short success moment; the app opens by itself. */
function Joined({
  name,
  logo,
  mark,
  onContinue,
}: {
  name: string
  logo?: string | null | undefined
  mark?: Mark | undefined
  onContinue: () => void
}) {
  const latest = useRef(onContinue)

  useEffect(() => {
    latest.current = onContinue
  })

  useEffect(() => {
    const timer = window.setTimeout(() => latest.current(), HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <output className="flex flex-col gap-8">
      <div className="flex flex-col items-center gap-5">
        <WorkspaceLogo name={name} logo={logo} mark={mark} size="xl" />
        <AuthHeading
          title="Você entrou"
          description={
            <>
              Agora você faz parte de{" "}
              <strong className="font-medium text-foreground">{name}</strong>.
            </>
          }
        />
      </div>
      <Button size="lg" className="h-11 w-full rounded-lg" onClick={onContinue}>
        Ir para o workspace
      </Button>
    </output>
  )
}
