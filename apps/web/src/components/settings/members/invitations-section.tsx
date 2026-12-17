import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, m, useReducedMotion } from "motion/react"
import {
  IconCheck,
  IconDots,
  IconMail,
  IconSend,
  IconX,
} from "@tabler/icons-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import { EmptyState } from "@/components/workspaces/empty-state"
import { apiErrorMessage } from "@/lib/api"
import { PRESET_LABEL } from "@/lib/workspaces/member-access"
import {
  useCancelInvitation,
  useResendInvitation,
} from "@/lib/workspaces/member-mutations"
import type { WorkspaceInvitation } from "@/lib/workspaces/types"
import { toast } from "@/lib/toast"

import { formatExpiry, formatExpiryTitle } from "./format"
import { LAYOUT_TRANSITION, rowVariants } from "./row-motion"

/** How long a resent row says "Enviado". */
const SENT_MS = 2200

export function InvitationsSection({
  invitations,
  canResend,
  canCancel,
}: {
  invitations: WorkspaceInvitation[]
  canResend: boolean
  canCancel: boolean
}) {
  const reduce = useReducedMotion() ?? false
  const variants = useMemo(() => rowVariants(reduce), [reduce])
  const cancel = useCancelInvitation()
  const listRef = useRef<HTMLUListElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Cancelled ids collapse at once; they come back only if the call fails.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())

  const visible = invitations.filter((invitation) => !gone.has(invitation.id))

  async function cancelInvitation(invitation: WorkspaceInvitation) {
    // Where focus goes once this row is gone: the next row's action, else the
    // previous one's, else the heading. Moved now: the row's button unmounts.
    // Only the ones showing: a phone's menu trigger or a desktop's button.
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-cancel]") ?? []
    ).filter((button) => button.checkVisibility())
    const index = buttons.findIndex(
      (button) => button.dataset.cancel === invitation.id
    )
    const neighbour =
      buttons[index + 1] ?? (index > 0 ? buttons[index - 1] : undefined)

    setGone((current) => new Set(current).add(invitation.id))
    ;(neighbour ?? headingRef.current)?.focus()

    try {
      await cancel.mutateAsync({ invitationId: invitation.id })
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível cancelar o convite. Tente novamente."
        )
      )
    } finally {
      setGone((current) => {
        const next = new Set(current)
        next.delete(invitation.id)
        return next
      })
    }
  }

  return (
    <section
      aria-labelledby="invitations-title"
      className="flex flex-col gap-2.5"
    >
      <h2
        id="invitations-title"
        ref={headingRef}
        tabIndex={-1}
        className="flex min-h-9 items-center px-0.5 text-sm font-medium outline-none"
      >
        Convites pendentes{" "}
        <span className="ml-1 font-mono text-xs font-normal text-muted-foreground tabular-nums">
          {visible.length}
        </span>
      </h2>

      {visible.length === 0 ? (
        <EmptyState
          icon={IconSend}
          title="Nenhum convite pendente"
          description={
            canResend
              ? "Quem você convidar aparece aqui até aceitar o convite."
              : "Os convites enviados aparecem aqui até serem aceitos."
          }
        />
      ) : null}

      <ul
        ref={listRef}
        aria-label="Convites pendentes"
        className={cn(
          "relative divide-y overflow-hidden rounded-xl border bg-card text-card-foreground",
          visible.length === 0 && "hidden"
        )}
      >
        <AnimatePresence initial={false} mode="popLayout" custom={false}>
          {visible.map((invitation) => (
            <m.li
              key={invitation.id}
              layout={reduce ? false : "position"}
              transition={LAYOUT_TRANSITION}
              variants={variants}
              initial="hidden"
              animate="show"
              exit="exit"
              className="flex min-h-16 items-center gap-3 bg-card px-4 py-3 sm:px-5 md:gap-3.5"
            >
              <InvitationRow
                invitation={invitation}
                canResend={canResend}
                canCancel={canCancel}
                onCancel={() => void cancelInvitation(invitation)}
              />
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  )
}

/** The access an invitation starts with. */
function PresetBadge({
  preset,
  className,
}: {
  preset: WorkspaceInvitation["preset"]
  className?: string
}) {
  return (
    <Badge variant="secondary" className={cn("max-w-40 min-w-0", className)}>
      <span className="truncate">{PRESET_LABEL[preset]}</span>
    </Badge>
  )
}

function InvitationRow({
  invitation,
  canResend,
  canCancel,
  onCancel,
}: {
  invitation: WorkspaceInvitation
  canResend: boolean
  canCancel: boolean
  onCancel: () => void
}) {
  const resend = useResendInvitation()
  const [sent, setSent] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  /** `fromMenu`: the phone's menu has closed, so a toast confirms instead. */
  async function resendInvitation(fromMenu = false) {
    try {
      await resend.mutateAsync({ invitationId: invitation.id })
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível reenviar o convite. Tente novamente."
        )
      )
      return
    }

    if (fromMenu) {
      toast.success(`Convite reenviado para ${invitation.email}`)
      return
    }
    setSent(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSent(false), SENT_MS)
  }

  return (
    <>
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
      >
        <IconMail className="size-4" />
      </span>

      <div className="flex min-w-0 flex-1 basis-40 flex-col">
        <span className="truncate text-sm font-medium">{invitation.email}</span>
        <span className="truncate text-[13px] text-muted-foreground">
          {/* A phone keeps the line to what matters: when it expires. */}
          <span className="max-md:hidden">
            Convidado por {invitation.inviterName}
            {" · "}
          </span>
          <time
            dateTime={invitation.expiresAt}
            title={formatExpiryTitle(invitation.expiresAt)}
            className="tabular-nums"
          >
            {formatExpiry(invitation.expiresAt)}
          </time>
        </span>
      </div>

      {/* Phone: one line, like a member row (badge, then a menu). */}
      <div className="flex shrink-0 items-center gap-3 md:hidden">
        <PresetBadge preset={invitation.preset} className="max-w-24" />
        {canResend || canCancel ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-11"
                  aria-label={`Ações para o convite de ${invitation.email}`}
                  data-cancel={invitation.id}
                />
              }
            >
              {resend.isPending ? (
                <Spinner aria-hidden />
              ) : (
                <IconDots aria-hidden />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              {canResend ? (
                <DropdownMenuItem
                  disabled={resend.isPending}
                  onClick={() => void resendInvitation(true)}
                >
                  <IconSend aria-hidden />
                  Reenviar convite
                </DropdownMenuItem>
              ) : null}
              {canCancel ? (
                <DropdownMenuItem variant="destructive" onClick={onCancel}>
                  <IconX aria-hidden />
                  Cancelar convite
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-3 max-md:hidden">
        <PresetBadge preset={invitation.preset} />

        {canResend || canCancel ? (
          <div className="flex shrink-0 items-center gap-1 max-md:ml-auto">
            {canResend ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-w-24 text-muted-foreground hover:text-foreground max-md:h-11"
                disabled={resend.isPending}
                aria-busy={resend.isPending || undefined}
                aria-label={`Reenviar convite para ${invitation.email}`}
                onClick={() => void resendInvitation()}
              >
                <span
                  aria-live="polite"
                  className="inline-flex items-center gap-1.5"
                >
                  {resend.isPending ? (
                    <Spinner aria-hidden />
                  ) : sent ? (
                    <IconCheck aria-hidden />
                  ) : (
                    <IconSend aria-hidden />
                  )}
                  {sent ? "Enviado" : "Reenviar"}
                </span>
              </Button>
            ) : null}
            {canCancel ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive max-md:h-11"
                aria-label={`Cancelar convite para ${invitation.email}`}
                data-cancel={invitation.id}
                onClick={onCancel}
              >
                Cancelar
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  )
}
