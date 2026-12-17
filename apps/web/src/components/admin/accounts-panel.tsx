import { useMemo, useState } from "react"
import { IconSearch } from "@tabler/icons-react"
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  useReducedMotion,
} from "motion/react"

import { Button } from "@workspace/ui/components/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import { rowVariants } from "@/components/settings/members/row-motion"
import { ConfirmWithCodeDialog } from "@/components/workspaces/confirm-with-code-dialog"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import {
  useAdminUsers,
  useBanUser,
  useRemoveUser,
  useRevokeUserSessions,
  useUnbanUser,
  type AdminUser,
} from "@/lib/admin/queries"
import { apiErrorMessage } from "@/lib/api"
import { toast } from "@/lib/toast"

import { useDebounced } from "@/hooks/use-debounced"
import { BanDialog, type BanChoice } from "./ban-dialog"
import { BAN_DURATION_LABELS, banUntilLong, devicesLabel } from "./format"
import { UserRow } from "./user-row"

const SEARCH_DELAY_MS = 250

const compactNumber = new Intl.NumberFormat("pt-BR", { notation: "compact" })
const fullNumber = new Intl.NumberFormat("pt-BR")

/** The count shown inside the search; compact from 10 000, full in the title. */
function countLabel(total: number | null, searching: boolean) {
  if (total === null) return null
  const label =
    total >= 10_000 ? compactNumber.format(total) : fullNumber.format(total)
  const noun = searching
    ? total === 1
      ? "resultado"
      : "resultados"
    : total === 1
      ? "conta"
      : "contas"
  return {
    label: `${label} ${noun}`,
    title: `${fullNumber.format(total)} ${noun}`,
  }
}

type Pending =
  | { kind: "ban"; user: AdminUser; choice: BanChoice }
  | { kind: "revoke"; user: AdminUser }
  | { kind: "remove"; user: AdminUser }

/**
 * Every account of the platform, and the three things an admin can do to one
 * (suspend, sign out everywhere, remove). One search with the count inside
 * it, one card of 64px rows. A row's status swaps in place when an action
 * lands, and a removed row leaves while the rest close the gap.
 */
export function AccountsPanel() {
  const reduce = useReducedMotion() ?? false
  const variants = useMemo(() => rowVariants(reduce), [reduce])

  const [query, setQuery] = useState("")
  const q = useDebounced(query.trim(), SEARCH_DELAY_MS)
  const usersQuery = useAdminUsers(q)

  const ban = useBanUser()
  const unban = useUnbanUser()
  const revoke = useRevokeUserSessions()
  const remove = useRemoveUser()

  // The last account opened for a suspension stays here while the dialog
  // fades out, so its title never empties mid-exit.
  const [banTarget, setBanTarget] = useState<AdminUser | null>(null)
  const [banOpen, setBanOpen] = useState(false)
  const [banKey, setBanKey] = useState(0)
  const [pending, setPending] = useState<Pending | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const pages = usersQuery.data?.pages
  // Offset pages can repeat a row when an account is created between them.
  const users = useMemo(() => {
    const seen = new Set<string>()
    return (pages ?? [])
      .flatMap((page) => page.users)
      .filter((user) => !seen.has(user.id) && Boolean(seen.add(user.id)))
  }, [pages])
  const total = pages?.[0]?.total ?? 0
  const searching = q !== ""
  const stale = usersQuery.isPlaceholderData

  const count = countLabel(usersQuery.data ? total : null, searching)

  function ask(next: Pending) {
    setPending(next)
    setConfirmOpen(true)
  }

  async function reactivate(user: AdminUser) {
    try {
      await unban.mutateAsync({ userId: user.id })
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          `Não foi possível reativar a conta de ${user.name}. Tente de novo.`
        )
      )
      return
    }
    toast(`Conta de ${user.name} reativada.`)
  }

  return (
    <LazyMotion features={domAnimation} strict>
      <section aria-label="Contas" className="flex flex-col gap-3">
        <InputGroup className="h-10 w-full max-md:h-11">
          <InputGroupAddon>
            {stale ? <Spinner /> : <IconSearch aria-hidden />}
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={query}
            placeholder="Nome ou e-mail completo"
            aria-label="Buscar contas por nome ou pelo e-mail completo"
            autoComplete="off"
            spellCheck={false}
            className="max-md:text-base"
            onChange={(event) => setQuery(event.target.value)}
          />
          {/* Mounted from the start: a live region inserted along with its
              text is not announced by every screen reader. */}
          <InputGroupAddon align="inline-end">
            <span
              aria-live="polite"
              title={count?.title}
              className="font-mono text-xs text-muted-foreground tabular-nums"
            >
              {count?.label}
            </span>
          </InputGroupAddon>
        </InputGroup>

        {usersQuery.isError && !usersQuery.data ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-xl border bg-card px-5 py-6"
          >
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">
                Não foi possível carregar as contas
              </p>
              <p className="text-sm text-muted-foreground">
                Verifique sua conexão e tente de novo.
              </p>
            </div>
            <Button
              variant="outline"
              className="max-md:h-11"
              onClick={() => void usersQuery.refetch()}
            >
              Tentar de novo
            </Button>
          </div>
        ) : !usersQuery.data ? (
          <RowsSkeleton />
        ) : users.length === 0 ? (
          <output className="block rounded-xl border border-dashed px-5 py-10 text-center text-sm text-pretty text-muted-foreground">
            {searching
              ? q.includes("@")
                ? `Nenhuma conta com o e-mail “${q}”.`
                : `Nenhuma conta encontrada para “${q}”. Para buscar por e-mail, digite o endereço completo.`
              : "Nenhuma conta ainda."}
          </output>
        ) : (
          <ul
            aria-label="Lista de contas"
            aria-busy={stale || undefined}
            className={cn(
              "relative divide-y overflow-hidden rounded-xl border bg-card text-card-foreground transition-opacity duration-150",
              stale && "opacity-60"
            )}
          >
            <AnimatePresence initial={false} mode="popLayout" custom={stale}>
              {users.map((user) => (
                <UserRow
                  key={user.id}
                  user={user}
                  // A new search swaps the list at once; only an
                  // action's own row animates.
                  instant={stale}
                  reduce={reduce}
                  variants={variants}
                  actions={{
                    onBan: (target) => {
                      setBanTarget(target)
                      setBanKey((key) => key + 1)
                      setBanOpen(true)
                    },
                    onUnban: (target) => void reactivate(target),
                    onRevoke: (target) => ask({ kind: "revoke", user: target }),
                    onRemove: (target) => ask({ kind: "remove", user: target }),
                  }}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}

        {usersQuery.hasNextPage ? (
          <Button
            variant="ghost"
            className="self-center text-muted-foreground max-md:h-11"
            disabled={stale || usersQuery.isFetchingNextPage}
            onClick={() =>
              void usersQuery.fetchNextPage().then((result) => {
                if (result.isFetchNextPageError) {
                  toast.error(
                    "Não foi possível carregar mais contas. Tente de novo."
                  )
                }
              })
            }
          >
            {usersQuery.isFetchingNextPage ? <Spinner /> : null}
            Mostrar mais
          </Button>
        ) : null}
      </section>

      <BanDialog
        open={banOpen}
        onOpenChange={setBanOpen}
        name={banTarget?.name ?? ""}
        formKey={banKey}
        onContinue={(choice) => {
          if (!banTarget) return
          setBanOpen(false)
          ask({ kind: "ban", user: banTarget, choice })
        }}
      />

      {pending ? (
        <PendingConfirmation
          key={`${pending.kind}:${pending.user.id}`}
          pending={pending}
          open={confirmOpen}
          onOpenChange={(open) => {
            setConfirmOpen(open)
            // Unmounts the dialog, so the next action starts from scratch.
            if (!open) setPending(null)
          }}
          onBan={(proof) =>
            pending.kind === "ban"
              ? ban.mutateAsync({
                  userId: pending.user.id,
                  ...pending.choice,
                  ...proof,
                })
              : Promise.resolve()
          }
          onRevoke={(proof) =>
            revoke.mutateAsync({ userId: pending.user.id, ...proof })
          }
          onRemove={(proof, confirmName) =>
            remove.mutateAsync({
              userId: pending.user.id,
              confirmName,
              ...proof,
            })
          }
        />
      ) : null}
    </LazyMotion>
  )
}

type Proof = Parameters<
  React.ComponentProps<typeof ConfirmWithCodeDialog>["onConfirm"]
>[0]["proof"]

/** The step-up for each action: same dialog, its own words. */
function PendingConfirmation({
  pending,
  open,
  onOpenChange,
  onBan,
  onRevoke,
  onRemove,
}: {
  pending: Pending
  open: boolean
  onOpenChange: (open: boolean) => void
  onBan: (proof: Proof) => Promise<unknown>
  onRevoke: (proof: Proof) => Promise<unknown>
  onRemove: (proof: Proof, confirmName: string) => Promise<unknown>
}) {
  const { user } = pending
  const who = (
    <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2.5">
      <MemberAvatar name={user.name} />
      <span className="grid min-w-0">
        <span className="truncate text-sm font-medium">{user.name}</span>
        <span className="truncate text-xs text-muted-foreground">
          {user.email}
        </span>
      </span>
    </div>
  )

  if (pending.kind === "ban") {
    const { duration, reason } = pending.choice
    return (
      <ConfirmWithCodeDialog
        open={open}
        onOpenChange={onOpenChange}
        action="ban-user"
        title={`Suspender a conta de ${user.name}?`}
        description={
          duration === "permanent"
            ? "A conta fica suspensa até alguém reativá-la. Todas as sessões terminam agora."
            : `A conta fica suspensa por ${BAN_DURATION_LABELS[duration]} e volta sozinha depois. Todas as sessões terminam agora.`
        }
        confirmLabel="Suspender conta"
        onConfirm={async ({ proof }) => {
          await onBan(proof)
          toast(`Conta de ${user.name} suspensa.`, {
            description: `Suspensa ${banUntilLong(
              duration === "permanent"
                ? null
                : new Date(Date.now() + DAYS[duration]).toISOString()
            )}.`,
          })
        }}
      >
        <div className="grid gap-2">
          {who}
          <p className="rounded-lg border px-3 py-2.5 text-sm text-pretty [overflow-wrap:anywhere]">
            <span className="text-muted-foreground">Motivo: </span>
            {reason}
          </p>
        </div>
      </ConfirmWithCodeDialog>
    )
  }

  if (pending.kind === "revoke") {
    return (
      <ConfirmWithCodeDialog
        open={open}
        onOpenChange={onOpenChange}
        action="revoke-user-sessions"
        title={`Encerrar as sessões de ${user.name}?`}
        description={`A conta de ${user.name} é desconectada de ${devicesLabel(user.sessions)} agora. Ela continua ativa: quem tiver a senha ou um passkey dela entra de novo. Se foi invadida, peça para trocar a senha e revisar os passkeys.`}
        confirmLabel="Encerrar sessões"
        onConfirm={async ({ proof }) => {
          await onRevoke(proof)
          toast(`Sessões de ${user.name} encerradas.`)
        }}
      >
        {who}
      </ConfirmWithCodeDialog>
    )
  }

  return (
    <ConfirmWithCodeDialog
      open={open}
      onOpenChange={onOpenChange}
      action="remove-user"
      title={`Remover a conta de ${user.name}?`}
      description="A conta e os workspaces em que ela está sozinha são excluídos. Nos outros workspaces, ela deixa de ser membro. Esta ação não pode ser desfeita."
      confirmLabel="Remover conta"
      confirmName={{
        expected: user.name,
        label: "Digite o nome da conta para confirmar",
      }}
      onConfirm={async ({ proof, confirmName }) => {
        await onRemove(proof, confirmName ?? "")
        toast(`Conta de ${user.name} removida.`)
      }}
    >
      {who}
    </ConfirmWithCodeDialog>
  )
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

const DAYS = {
  "1d": MS_PER_DAY,
  "7d": 7 * MS_PER_DAY,
  "30d": 30 * MS_PER_DAY,
} as const

function RowsSkeleton() {
  return (
    <div
      className="divide-y rounded-xl border bg-card"
      aria-busy
      aria-label="Carregando"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="flex min-h-16 items-center gap-3 px-4 sm:px-5"
        >
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-40 max-w-full" />
          </div>
          <Skeleton className="h-3 w-16" />
          <Skeleton className="size-8 rounded-md" />
        </div>
      ))}
    </div>
  )
}
