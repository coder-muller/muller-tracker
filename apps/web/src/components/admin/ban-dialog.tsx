import { useId, useState } from "react"
import {
  BAN_DURATION_KEYS,
  BAN_REASON_MAX_LENGTH,
  type BanDuration,
} from "api/admin-shared"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Textarea } from "@workspace/ui/components/textarea"

import { BAN_DURATION_LABELS } from "./format"

export type BanChoice = { duration: BanDuration; reason: string }

/**
 * The first step of a suspension: for how long and why. Nothing is sent
 * here; "Continuar" hands the choice to the confirmation (passkey or code),
 * like the transfer of a workspace.
 */
export function BanDialog({
  open,
  onOpenChange,
  name,
  formKey,
  onContinue,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  /** Changes on every open, so a new suspension starts blank. */
  formKey: number
  onContinue: (choice: BanChoice) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Stays mounted while the dialog fades out, so it never closes empty. */}
        <BanForm key={formKey} name={name} onContinue={onContinue} />
      </DialogContent>
    </Dialog>
  )
}

function BanForm({
  name,
  onContinue,
}: {
  name: string
  onContinue: (choice: BanChoice) => void
}) {
  const id = useId()
  const [duration, setDuration] = useState<BanDuration>("7d")
  const [reason, setReason] = useState("")
  const [tried, setTried] = useState(false)
  const missing = reason.trim() === ""

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setTried(true)
        if (!missing) onContinue({ duration, reason: reason.trim() })
      }}
    >
      <DialogHeader>
        <DialogTitle>Suspender a conta de {name}</DialogTitle>
        <DialogDescription>
          A pessoa é desconectada de todos os dispositivos e não consegue entrar
          enquanto a suspensão durar.
        </DialogDescription>
      </DialogHeader>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Duração</legend>
        <div className="grid grid-cols-4 gap-0.5 rounded-lg bg-muted p-0.5">
          {BAN_DURATION_KEYS.map((key) => (
            <label
              key={key}
              className="relative flex h-9 cursor-pointer items-center justify-center rounded-md px-1 text-[13px] whitespace-nowrap text-muted-foreground transition-[background-color,color,box-shadow] duration-150 ease-out-strong has-checked:bg-card has-checked:font-medium has-checked:text-foreground has-checked:shadow-xs has-focus-visible:ring-3 has-focus-visible:ring-ring/50 motion-reduce:transition-none max-sm:h-11"
            >
              <input
                type="radio"
                name={`${id}-duration`}
                value={key}
                checked={duration === key}
                onChange={() => setDuration(key)}
                className="sr-only"
              />
              {BAN_DURATION_LABELS[key]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-2">
        <label htmlFor={`${id}-reason`} className="text-sm font-medium">
          Motivo
        </label>
        <Textarea
          id={`${id}-reason`}
          value={reason}
          maxLength={BAN_REASON_MAX_LENGTH}
          rows={3}
          placeholder="Conta criada para enviar spam nos convites."
          aria-invalid={tried && missing ? true : undefined}
          aria-describedby={`${id}-reason-help`}
          onChange={(event) => setReason(event.target.value)}
          className="min-h-20 resize-none max-md:text-base"
        />
        <p
          id={`${id}-reason-help`}
          aria-live="polite"
          className={
            tried && missing
              ? "text-xs text-destructive"
              : "text-xs text-muted-foreground"
          }
        >
          {tried && missing
            ? "Escreva o motivo para continuar."
            : "Só administradores veem o motivo."}
        </p>
      </div>

      <DialogFooter>
        <Button type="submit" className="h-11 rounded-lg sm:h-10">
          Continuar
        </Button>
      </DialogFooter>
    </form>
  )
}
