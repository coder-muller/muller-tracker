import { useEffect, useId, useRef, useState } from "react"
import { IconCheck, IconPencil } from "@tabler/icons-react"
import type { ZodType } from "zod"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

/** How long "Salvo" stays before it fades. */
const SAVED_MS = 1800

/** Focuses whichever edit trigger is showing (desktop pencil or phone field). */
function focusTrigger(root: HTMLElement | null) {
  const triggers = root?.querySelectorAll<HTMLElement>("[data-edit-trigger]")
  Array.from(triggers ?? [])
    .find((trigger) => trigger.checkVisibility())
    ?.focus()
}

/**
 * A setting's value at rest, with the way to change it. On a pointer screen:
 * the text on the trailing side and a quiet pencil. On a phone: one soft
 * field across the row, text on the leading edge and the pencil inside it,
 * so the tap target is the whole value. `saved` swaps the phone's pencil
 * for a check for a moment (the desktop says "Salvo" beside it).
 */
export function EditableValue({
  label,
  value,
  onEdit,
  editLabel = `Editar ${label.toLowerCase()}`,
  saved = false,
}: {
  label: string
  value: string
  onEdit: () => void
  editLabel?: string
  saved?: boolean
}) {
  return (
    <>
      <button
        type="button"
        onClick={onEdit}
        aria-label={`${label}: ${value}. Editar`}
        className="flex h-9 min-w-0 items-center rounded-lg px-2.5 text-sm transition-[background-color] duration-150 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:hidden"
      >
        <span className="truncate">{value}</span>
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        data-edit-trigger
        aria-label={editLabel}
        onClick={onEdit}
        className="shrink-0 rounded-lg text-muted-foreground hover:text-foreground max-sm:hidden"
      >
        <IconPencil aria-hidden className="size-4" />
      </Button>

      <button
        type="button"
        data-edit-trigger
        onClick={onEdit}
        aria-label={`${label}: ${value}. ${editLabel}`}
        className="flex h-11 w-full min-w-0 items-center gap-3 rounded-lg bg-muted/60 px-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted sm:hidden"
      >
        <span className="min-w-0 flex-1 truncate">{value}</span>
        {saved ? (
          <IconCheck aria-hidden className="size-4 shrink-0" />
        ) : (
          <IconPencil
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
          />
        )}
      </button>
    </>
  )
}

/**
 * A value that reads as text and edits in place. At rest: the text on the
 * trailing side and a quiet pencil. Clicking either turns the text into a
 * soft field in the same spot (still right-aligned, no box jump) and the
 * pencil into a check that saves. Enter and leaving the field save too;
 * Escape puts the old value back. "Salvo" fades in beside it, then away.
 *
 * Validation runs through the given schema, so the rules stay those of the
 * forms elsewhere in the app.
 */
export function InlineTextField({
  label,
  value,
  onSave,
  schema,
  readOnly = false,
  maxLength,
  autoComplete = "off",
}: {
  /** Names the field for assistive tech ("Nome", "Nome do workspace"). */
  label: string
  value: string
  onSave: (next: string) => Promise<void>
  schema?: ZodType<string, string>
  readOnly?: boolean
  maxLength?: number
  autoComplete?: string
}) {
  const errorId = useId()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  // Set while a save started from the check button runs, so the blur that
  // the click causes does not start a second one.
  const saving = useRef(false)

  useEffect(() => {
    if (!saved) return undefined
    const timer = window.setTimeout(() => setSaved(false), SAVED_MS)
    return () => window.clearTimeout(timer)
  }, [saved])

  function start() {
    setDraft(value)
    setError(null)
    setSaved(false)
    setEditing(true)
    // After the input mounts.
    requestAnimationFrame(() => inputRef.current?.select())
  }

  function cancel() {
    setDraft(value)
    setError(null)
    setEditing(false)
    requestAnimationFrame(() => focusTrigger(rootRef.current))
  }

  async function commit() {
    if (saving.current) return
    const parsed = schema ? schema.safeParse(draft) : null
    if (parsed && !parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Valor inválido")
      inputRef.current?.focus()
      return
    }
    const next = parsed ? parsed.data : draft.trim()

    if (next === value) {
      setEditing(false)
      return
    }

    saving.current = true
    setPending(true)
    try {
      await onSave(next)
      setEditing(false)
      setSaved(true)
      requestAnimationFrame(() => focusTrigger(rootRef.current))
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message
          ? failure.message
          : "Não foi possível salvar. Tente novamente."
      )
      inputRef.current?.focus()
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  if (readOnly) {
    return (
      <span className="truncate text-sm [overflow-wrap:anywhere] sm:px-2.5">
        {value}
      </span>
    )
  }

  return (
    <div
      ref={rootRef}
      className="flex min-w-0 flex-col items-end gap-1 max-sm:w-full max-sm:items-stretch"
    >
      <div className="flex min-w-0 items-center gap-1 max-sm:w-full">
        <span
          aria-live="polite"
          className={cn(
            "flex items-center gap-1 pr-1 text-xs text-muted-foreground transition-opacity duration-200 ease-out-strong motion-reduce:transition-none max-sm:sr-only",
            saved ? "opacity-100" : "opacity-0"
          )}
        >
          {saved ? (
            <>
              <IconCheck aria-hidden className="size-3.5" />
              Salvo
            </>
          ) : null}
        </span>

        {editing ? (
          <>
            <input
              ref={inputRef}
              aria-label={label}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              value={draft}
              maxLength={maxLength}
              autoComplete={autoComplete}
              disabled={pending}
              onChange={(event) => {
                setDraft(event.target.value)
                if (error) setError(null)
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  void commit()
                } else if (event.key === "Escape") {
                  event.preventDefault()
                  cancel()
                }
              }}
              onBlur={(event) => {
                // Leaving for the check button is its click, not a blur save.
                if (event.relatedTarget?.closest("[data-inline-save]")) return
                void commit()
              }}
              className="h-9 w-56 min-w-0 rounded-lg bg-muted px-2.5 text-right text-sm outline-none aria-invalid:ring-2 aria-invalid:ring-destructive/30 max-sm:h-11 max-sm:flex-1 max-sm:px-3 max-sm:text-left max-sm:text-base"
            />
            <Button
              type="button"
              size="icon-sm"
              data-inline-save
              aria-label={`Salvar ${label.toLowerCase()}`}
              disabled={pending}
              onClick={() => void commit()}
              className="shrink-0 rounded-lg max-sm:size-11"
            >
              {pending ? (
                <Spinner aria-hidden />
              ) : (
                <IconCheck aria-hidden className="size-4" />
              )}
            </Button>
          </>
        ) : (
          <EditableValue
            label={label}
            value={value}
            onEdit={start}
            saved={saved}
          />
        )}
      </div>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="animate-message-in text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  )
}
