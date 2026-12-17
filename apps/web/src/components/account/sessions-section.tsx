import { useRef, useState } from "react"
import {
  AnimatePresence,
  LazyMotion,
  domMax,
  m,
  useReducedMotion,
} from "motion/react"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { formatDateTime, parseUserAgent } from "@/components/account/user-agent"
import {
  useRevokeOtherSessions,
  useRevokeSession,
} from "@/lib/account/mutations"
import { useSessions } from "@/lib/account/queries"
import { apiErrorMessage } from "@/lib/api"
import { EASE_OUT_STRONG } from "@/lib/motion"
import { toast } from "@/lib/toast"

import { IconDeviceDesktop, IconDeviceMobile } from "@tabler/icons-react"

export function SessionsSection() {
  const sessions = useSessions()
  const revokeOthers = useRevokeOtherSessions()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const others = sessions.data?.filter((session) => !session.isCurrent) ?? []

  async function endOthers() {
    try {
      await revokeOthers.mutateAsync()
      setConfirmOpen(false)
      headingRef.current?.focus()
      toast.success("Outras sessões encerradas.")
    } catch (failure) {
      toast.error(
        apiErrorMessage(
          failure,
          "Não foi possível encerrar as sessões. Tente novamente."
        )
      )
    }
  }

  return (
    <section aria-labelledby="account-sessions-title" className="flex flex-col">
      {/* Same group heading as the other sections; the bulk action sits on
          its trailing side, quiet, since ending one session is the common case. */}
      <div className="mb-2.5 flex items-center justify-between gap-3 px-0.5">
        <h2
          id="account-sessions-title"
          ref={headingRef}
          tabIndex={-1}
          className="text-sm font-medium outline-none"
        >
          Sessões
        </h2>
        {others.length > 0 ? (
          <button
            type="button"
            className="rounded-sm text-[13px] text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
            onClick={() => setConfirmOpen(true)}
          >
            Encerrar as outras
          </button>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
        {sessions.isPending ? (
          <SessionsSkeleton />
        ) : sessions.isError ? (
          <div className="flex flex-col items-start gap-3 p-4 sm:p-6">
            <p className="text-sm text-muted-foreground">
              Não foi possível carregar as sessões.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-lg max-sm:h-11"
              onClick={() => void sessions.refetch()}
            >
              Tentar de novo
            </Button>
          </div>
        ) : (
          <LazyMotion features={domMax} strict>
            <SessionList sessions={sessions.data} />
          </LazyMotion>
        )}
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Encerrar outras sessões?</AlertDialogTitle>
            <AlertDialogDescription>
              {others.length === 1
                ? "O outro dispositivo será desconectado e precisará entrar de novo."
                : `Os outros ${others.length} dispositivos serão desconectados e precisarão entrar de novo.`}{" "}
              Este aqui continua conectado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              size="lg"
              className="h-11 rounded-lg sm:h-8 sm:px-3"
              disabled={revokeOthers.isPending}
            >
              Cancelar
            </AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              size="lg"
              className="h-11 rounded-lg sm:h-8 sm:px-3"
              disabled={revokeOthers.isPending}
              aria-busy={revokeOthers.isPending || undefined}
              onClick={() => void endOthers()}
            >
              {revokeOthers.isPending ? (
                <Spinner role="presentation" aria-hidden />
              ) : null}
              Encerrar sessões
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function SessionsSkeleton() {
  return (
    <div aria-hidden>
      {[0, 1].map((index) => (
        <div
          key={index}
          className="flex min-h-16 items-center gap-3 border-b px-4 py-3 last:border-b-0 sm:px-5 md:gap-3.5"
        >
          <Skeleton className="size-9 rounded-lg" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

type SessionRow = NonNullable<ReturnType<typeof useSessions>["data"]>[number]

function SessionList({ sessions }: { sessions: SessionRow[] }) {
  const reduce = useReducedMotion() ?? false
  const revoke = useRevokeSession()
  // Several revokes can run at once: one entry per token, not a single slot.
  const [pendingTokens, setPendingTokens] = useState<ReadonlySet<string>>(
    new Set()
  )
  const listRef = useRef<HTMLUListElement>(null)

  async function end(session: SessionRow) {
    // Where focus goes once this row is gone: its neighbour's button.
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("[data-revoke]") ??
        []
    )
    const index = buttons.findIndex(
      (button) => button.dataset.revoke === session.token
    )
    const neighbour = buttons[index + 1] ?? buttons[index - 1]

    setPendingTokens((current) => new Set(current).add(session.token))
    try {
      await revoke.mutateAsync({ token: session.token })
      neighbour?.focus()
      toast.success("Sessão encerrada.")
    } catch (failure) {
      toast.error(
        apiErrorMessage(
          failure,
          "Não foi possível encerrar a sessão. Tente novamente."
        )
      )
    } finally {
      setPendingTokens((current) => {
        const next = new Set(current)
        next.delete(session.token)
        return next
      })
    }
  }

  return (
    <ul ref={listRef} className="relative">
      <AnimatePresence mode="popLayout" initial={false}>
        {sessions.map((session) => {
          const device = parseUserAgent(session.userAgent)
          const Icon =
            device.kind === "mobile" ? IconDeviceMobile : IconDeviceDesktop
          const ending = pendingTokens.has(session.token)

          return (
            <m.li
              key={session.id}
              layout="position"
              initial={false}
              exit={{
                opacity: 0,
                x: reduce ? 0 : -8,
                transition: { duration: 0.16, ease: EASE_OUT_STRONG },
              }}
              transition={{ duration: 0.2, ease: EASE_OUT_STRONG }}
              className="flex min-h-16 items-center gap-3 border-b bg-card px-4 py-3 last:border-b-0 sm:px-5 md:gap-3.5"
            >
              <span
                aria-hidden
                className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
              >
                <Icon className="size-5" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium">{device.label}</span>
                  {session.isCurrent ? (
                    <Badge variant="secondary">Este dispositivo</Badge>
                  ) : null}
                </div>
                {/* A phone keeps one line: when it was last used. */}
                <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground tabular-nums">
                  {session.ipAddress ? (
                    <span className="max-sm:hidden">{session.ipAddress}</span>
                  ) : null}
                  <span className="whitespace-nowrap max-sm:hidden">
                    Iniciada em {formatDateTime(session.createdAt)}
                  </span>
                  <span>
                    Última atividade {formatDateTime(session.updatedAt)}
                  </span>
                </p>
              </div>
              {session.isCurrent ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-revoke={session.token}
                  className="h-9 shrink-0 rounded-lg text-muted-foreground hover:text-foreground max-sm:h-11"
                  disabled={ending}
                  aria-busy={ending || undefined}
                  aria-label={`Encerrar sessão: ${device.label}`}
                  onClick={() => void end(session)}
                >
                  {ending ? <Spinner role="presentation" aria-hidden /> : null}
                  Encerrar
                </Button>
              )}
            </m.li>
          )
        })}
      </AnimatePresence>
    </ul>
  )
}
