import { useEffect, useRef, useState, type RefObject } from "react"
import {
  AnimatePresence,
  LazyMotion,
  domMax,
  m,
  useReducedMotion,
} from "motion/react"
import { IconDots, IconPencil, IconTrash } from "@tabler/icons-react"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { AddPasskeyDialog } from "@/components/account/add-passkey-dialog"
import {
  PASSKEY_NAME_MAX,
  passkeyProvider,
} from "@/components/account/passkey-names"
import { SettingsSection } from "@/components/workspaces/settings-section"
import {
  useDeletePasskey,
  useRenamePasskey,
} from "@/lib/account/passkey-mutations"
import { apiErrorMessage } from "@/lib/api"
import { supportsPasskeys, usePasskeys } from "@/lib/auth/passkeys"
import { EASE_OUT_STRONG } from "@/lib/motion"
import { toast } from "@/lib/toast"

const createdFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

function formatCreated(value: Date | string | number): string | null {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : createdFormat.format(date)
}

type PasskeyItem = NonNullable<ReturnType<typeof usePasskeys>["data"]>[number]

function passkeyName(passkey: PasskeyItem): string {
  return passkey.name?.trim() || "Passkey"
}

/**
 * Sign in without a password: the list of passkeys, with rename and remove,
 * and the way to add one. Adding is hidden when the browser has no WebAuthn.
 */
export function PasskeysSection() {
  const passkeys = usePasskeys()
  const [adding, setAdding] = useState(false)
  const [supported] = useState(supportsPasskeys)
  // Lives here, not in the list: the list unmounts with the last passkey, and
  // the dialog must outlive that to finish its exit. The passkey stays set
  // while the dialog fades out, so its name does too.
  const [removing, setRemoving] = useState<PasskeyItem | null>(null)
  const [removeOpen, setRemoveOpen] = useState(false)
  const addRef = useRef<HTMLButtonElement>(null)

  const count = passkeys.data?.length ?? 0
  const empty = passkeys.isSuccess && count === 0

  return (
    <>
      <SettingsSection
        heading="Passkeys"
        title="Entrar sem senha"
        description="Entre com Touch ID, Face ID ou o bloqueio de tela, sem senha."
        note={
          supported
            ? undefined
            : "Este navegador não oferece passkeys. Abra a conta em outro navegador para adicionar um."
        }
        footer={
          supported ? (
            <Button
              ref={addRef}
              type="button"
              variant={empty ? "default" : "outline"}
              className="h-11 shrink-0 rounded-lg sm:h-8 sm:px-3"
              disabled={passkeys.isPending}
              onClick={() => setAdding(true)}
            >
              Adicionar passkey
            </Button>
          ) : null
        }
      >
        {passkeys.isPending ? (
          <PasskeysSkeleton />
        ) : passkeys.isError ? (
          <div className="flex flex-col items-start gap-3 p-4 sm:px-5">
            <p className="text-sm text-muted-foreground">
              Não foi possível carregar os passkeys.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-lg max-sm:h-11"
              onClick={() => void passkeys.refetch()}
            >
              Tentar de novo
            </Button>
          </div>
        ) : count > 0 ? (
          <LazyMotion features={domMax} strict>
            <PasskeyList
              passkeys={passkeys.data}
              onRemove={(passkey) => {
                setRemoving(passkey)
                setRemoveOpen(true)
              }}
            />
          </LazyMotion>
        ) : null}
      </SettingsSection>

      <RemovePasskeyDialog
        passkey={removing}
        open={removeOpen}
        onClose={() => setRemoveOpen(false)}
        // The row's menu is gone with the passkey: focus the add button.
        finalFocus={addRef}
      />

      {supported ? (
        <AddPasskeyDialog open={adding} onOpenChange={setAdding} />
      ) : null}
    </>
  )
}

/** Same padding and lines as a real row, so loading never shifts the page. */
function PasskeysSkeleton() {
  return (
    <div aria-hidden>
      <div className="flex min-h-16 items-center gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-32" />
          </div>
          <div className="flex h-[1.5em] items-center text-[13px]">
            <Skeleton className="h-3 w-44 max-w-full" />
          </div>
        </div>
        <Skeleton className="size-9 shrink-0 rounded-lg max-sm:size-11" />
      </div>
    </div>
  )
}

function PasskeyList({
  passkeys,
  onRemove,
}: {
  passkeys: PasskeyItem[]
  onRemove: (passkey: PasskeyItem) => void
}) {
  const reduce = useReducedMotion() ?? false

  return (
    <ul className="relative">
      <AnimatePresence mode="popLayout" initial={false}>
        {passkeys.map((passkey) => (
          <PasskeyRow
            key={passkey.id}
            passkey={passkey}
            reduce={reduce}
            onRemove={() => onRemove(passkey)}
          />
        ))}
      </AnimatePresence>
    </ul>
  )
}

function PasskeyRow({
  passkey,
  reduce,
  onRemove,
}: {
  passkey: PasskeyItem
  reduce: boolean
  onRemove: () => void
}) {
  const [editing, setEditing] = useState(false)
  const name = passkeyName(passkey)
  const provider = passkeyProvider(passkey.aaguid)
  const created = formatCreated(passkey.createdAt)
  // Choosing "Renomear" must not hand focus back to the menu's trigger.
  const renameChosen = useRef(false)

  // Once editing ends, later menu closes return focus to the trigger again.
  useEffect(() => {
    if (!editing) renameChosen.current = false
  }, [editing])

  return (
    <m.li
      layout={reduce ? false : "position"}
      initial={{ opacity: 0 }}
      animate={{
        opacity: 1,
        transition: { duration: 0.18, ease: EASE_OUT_STRONG },
      }}
      exit={{
        opacity: 0,
        transition: { duration: 0.15, ease: EASE_OUT_STRONG },
      }}
      transition={{ duration: 0.2, ease: EASE_OUT_STRONG }}
      className="flex min-h-16 items-center gap-3 border-b bg-card px-4 py-3 last:border-b-0 sm:px-5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {editing ? (
          <RenameField passkey={passkey} onDone={() => setEditing(false)} />
        ) : (
          <>
            <p
              className="truncate text-sm font-medium"
              title={name.length > 24 ? name : undefined}
            >
              {name}
            </p>
            <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
              {provider ? <span className="truncate">{provider}</span> : null}
              {created ? (
                <span className="whitespace-nowrap">Criado em {created}</span>
              ) : null}
            </p>
          </>
        )}
      </div>

      {editing ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Ações do passkey ${name}`}
            className="flex size-9 shrink-0 touch-manipulation items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[popup-open]:bg-muted data-[popup-open]:text-foreground max-sm:size-11 [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
          >
            <IconDots aria-hidden className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={4}
            className="w-40 rounded-xl p-1.5"
            finalFocus={() => !renameChosen.current}
          >
            <DropdownMenuItem
              className="h-9 gap-2.5 rounded-lg px-2.5 text-sm max-md:min-h-11"
              onClick={() => {
                renameChosen.current = true
                setEditing(true)
              }}
            >
              <IconPencil aria-hidden />
              Renomear
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              className="h-9 gap-2.5 rounded-lg px-2.5 text-sm max-md:min-h-11"
              onClick={onRemove}
            >
              <IconTrash aria-hidden />
              Remover
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </m.li>
  )
}

/** Enter or leaving the field saves; Esc cancels. */
function RenameField({
  passkey,
  onDone,
}: {
  passkey: PasskeyItem
  onDone: () => void
}) {
  const rename = useRenamePasskey()
  const current = passkeyName(passkey)
  const [value, setValue] = useState(passkey.name ?? "")
  // One save per edit: Enter and the blur that follows must not both send.
  const settled = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  async function save() {
    if (settled.current) return
    settled.current = true

    const next = value.trim()
    if (!next || next === current) {
      onDone()
      return
    }

    try {
      await rename.mutateAsync({ id: passkey.id, name: next })
      onDone()
    } catch (failure) {
      settled.current = false
      // The field was disabled while saving; give focus back once enabled.
      requestAnimationFrame(() => inputRef.current?.focus())
      toast.error(
        apiErrorMessage(
          failure,
          "Não foi possível renomear o passkey. Tente novamente."
        )
      )
    }
  }

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        aria-label="Nome do passkey"
        value={value}
        maxLength={PASSKEY_NAME_MAX}
        enterKeyHint="done"
        autoComplete="off"
        autoCapitalize="sentences"
        spellCheck={false}
        disabled={rename.isPending}
        className="h-9 rounded-lg max-sm:h-11"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setValue(event.currentTarget.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            void save()
          } else if (event.key === "Escape") {
            // The dialog or sheet around must not also close.
            event.stopPropagation()
            settled.current = true
            onDone()
          }
        }}
      />
    </div>
  )
}

function RemovePasskeyDialog({
  passkey,
  open,
  onClose,
  finalFocus,
}: {
  passkey: PasskeyItem | null
  open: boolean
  onClose: () => void
  /** Where focus goes after a removal (the row that held the trigger is gone). */
  finalFocus: RefObject<HTMLElement | null>
}) {
  const removed = useRef(false)
  const remove = useDeletePasskey()

  async function confirm() {
    if (!passkey) return

    try {
      await remove.mutateAsync({ id: passkey.id })
      removed.current = true
      onClose()
      toast.success("Passkey removido.")
    } catch (failure) {
      toast.error(
        apiErrorMessage(
          failure,
          "Não foi possível remover o passkey. Tente novamente."
        )
      )
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !remove.isPending) onClose()
      }}
    >
      <AlertDialogContent
        finalFocus={() => {
          if (!removed.current) return true
          removed.current = false
          return finalFocus.current ?? true
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            Remover o passkey ‘{passkey ? passkeyName(passkey) : ""}’?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Você não poderá mais entrar com ele.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            size="lg"
            className="h-11 rounded-lg sm:h-8 sm:px-3"
            disabled={remove.isPending}
          >
            Cancelar
          </AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            size="lg"
            className="h-11 rounded-lg sm:h-8 sm:px-3"
            disabled={remove.isPending}
            aria-busy={remove.isPending || undefined}
            onClick={() => void confirm()}
          >
            {remove.isPending ? (
              <Spinner role="presentation" aria-hidden />
            ) : null}
            Remover passkey
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
