import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type Ref,
} from "react"
import { MAX_INVITE_EMAILS } from "api/workspaces-shared"
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from "motion/react"
import { IconX } from "@tabler/icons-react"

import { Input } from "@workspace/ui/components/input"
import { cn } from "@workspace/ui/lib/utils"

import { EASE_OUT_STRONG } from "@/lib/motion"
import { isValidEmail } from "@/lib/workspaces/schemas"

/** `Ana <ana@x.com>` pasted from a mail client leaves `<ana@x.com>`. */
function clean(token: string) {
  return token.replace(/^[<"']+|[>"']+$/g, "").toLowerCase()
}

/**
 * Splits typed or pasted text into addresses: commas, semicolons and
 * newlines end an entry; inside an entry, `Name <address>` keeps only the
 * address and anything else is split on whitespace.
 */
function parseEmails(text: string): string[] {
  return text
    .split(/[,;\r\n]+/)
    .flatMap((entry) => {
      const angled = [...entry.matchAll(/<([^<>\s]+)>/g)].map(
        (match) => match[1] ?? ""
      )
      return angled.length > 0 ? angled : entry.split(/\s+/)
    })
    .map(clean)
    .filter(Boolean)
}

const NOTE_MS = 2400

type Props = {
  id: string
  /** Every entry, valid or not: the form's schema decides what may be sent. */
  value: string[]
  onChange: (emails: string[]) => void
  onBlur?: () => void
  max?: number
  disabled?: boolean
  invalid?: boolean
  placeholder?: string
  "aria-describedby"?: string
  /** The text input, so a form can focus it (react-hook-form's `field.ref`). */
  ref?: Ref<HTMLInputElement>
}

/**
 * Several e-mails in one field: a plain input with an "Adicionar" button, and
 * the people added listed below it. Enter, Tab, comma, semicolon, the button
 * or leaving the field commit what is typed; pasting a list adds every
 * address at once. Duplicates are ignored with a short inline note, an
 * address that is not an e-mail stays in the list (quietly marked) so it can
 * be removed, and at `max` nothing more is added.
 *
 * The list is a `ul` with a remove button per row; additions, removals and
 * ignored entries are announced in a polite live region. Rows grow and
 * collapse in height and opacity (180ms in, 140ms out, all at once, no
 * stagger; opacity only for reduced motion). After a removal focus moves to
 * the next row's remove button, else the previous, else the input.
 */
export function EmailChipsInput({
  id,
  value,
  onChange,
  onBlur,
  max = MAX_INVITE_EMAILS,
  disabled,
  invalid,
  placeholder = "nome@exemplo.com",
  "aria-describedby": describedBy,
  ref,
}: Props) {
  const reduce = useReducedMotion() ?? false
  const [draft, setDraftState] = useState("")
  const [note, setNote] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState("")
  const inputRef = useRef<HTMLInputElement | null>(null)
  const removeButtons = useRef(new Map<string, HTMLButtonElement>())
  const noteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The draft is also kept in a ref: Tab commits and blur follows in the same
  // tick, before state has re-rendered, and must not commit twice.
  const draftRef = useRef("")
  const full = value.length >= max
  const visibleNote = note ?? (full ? `Até ${max} convites por vez` : null)

  useEffect(() => () => clearTimeout(noteTimer.current), [])

  const setInput = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )

  function setDraft(next: string) {
    draftRef.current = next
    setDraftState(next)
  }

  function flash(text: string) {
    clearTimeout(noteTimer.current)
    setNote(text)
    noteTimer.current = setTimeout(() => setNote(null), NOTE_MS)
  }

  /** Adds the tokens that are new and tells the person what was left out. */
  function add(tokens: string[]) {
    const seen = new Set(value)
    const fresh: string[] = []
    let duplicates = 0
    let overflow = 0

    for (const token of tokens) {
      if (seen.has(token)) {
        duplicates += 1
      } else if (value.length + fresh.length >= max) {
        overflow += 1
      } else {
        seen.add(token)
        fresh.push(token)
      }
    }

    if (fresh.length > 0) onChange([...value, ...fresh])

    const parts: string[] = []
    if (fresh.length === 1) parts.push(`${fresh[0]} adicionado.`)
    if (fresh.length > 1) parts.push(`${fresh.length} pessoas adicionadas.`)
    if (overflow > 0) {
      const text = `Até ${max} convites por vez`
      parts.push(`${text}.`)
      flash(text)
    } else if (duplicates > 0) {
      const text = "Já está na lista"
      parts.push(`${text}.`)
      flash(text)
    }
    if (parts.length > 0) setAnnouncement(parts.join(" "))
  }

  /** Commits the whole draft. */
  function commit() {
    const text = draftRef.current
    if (!text.trim()) return
    setDraft("")
    add(parseEmails(text))
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const text = event.target.value
    const cut = Math.max(text.lastIndexOf(","), text.lastIndexOf(";"))

    if (cut === -1) {
      setDraft(text)
      return
    }

    // A comma or semicolon ends an entry: keep what follows it as the draft.
    setDraft(text.slice(cut + 1).trimStart())
    add(parseEmails(text.slice(0, cut)))
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text")
    if (!/[\s,;]/.test(text.trim())) return

    // A list: take all of it at once instead of letting the browser flatten it.
    event.preventDefault()
    const pending = draftRef.current
    setDraft("")
    add(parseEmails(`${pending},${text}`))
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!draftRef.current.trim()) return

    if (event.key === "Enter") {
      // Commit the entry, not the form.
      event.preventDefault()
      commit()
    } else if (event.key === "Tab" && !event.shiftKey) {
      // Commit and let focus move on.
      commit()
    }
  }

  function handleBlur() {
    commit()
    onBlur?.()
  }

  function remove(email: string, index: number) {
    const target = value[index + 1] ?? value[index - 1]
    const next = target ? removeButtons.current.get(target) : undefined

    onChange(value.filter((item) => item !== email))
    setAnnouncement(`${email} removido.`)
    // Focus first: the row that is leaving takes its button with it.
    if (next) next.focus()
    else inputRef.current?.focus()
  }

  function clear() {
    onChange([])
    setAnnouncement("Lista limpa.")
    inputRef.current?.focus()
  }

  const grow = reduce ? { opacity: 0 } : { opacity: 0, height: 0 }
  const shown = reduce ? { opacity: 1 } : { opacity: 1, height: "auto" }
  const into = { duration: 0.18, ease: EASE_OUT_STRONG }
  const out = { duration: 0.14, ease: EASE_OUT_STRONG }

  return (
    <LazyMotion features={domAnimation} strict>
      {/* inline-size containment: fill the field but never widen it for a long address. */}
      <div className="flex w-full flex-col gap-2 [contain:inline-size]">
        <div className="relative">
          <Input
            id={id}
            ref={setInput}
            type="text"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            value={draft}
            disabled={disabled}
            placeholder={placeholder}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={handleChange}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            onBlur={handleBlur}
            className="h-11 rounded-lg pr-24 pl-3"
          />
          <button
            type="button"
            disabled={disabled || !draft.trim()}
            // Keep focus in the input: pressing the button is not leaving it.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              commit()
              inputRef.current?.focus()
            }}
            className="absolute top-1/2 right-1.5 h-8 -translate-y-1/2 rounded-md bg-foreground px-3 text-sm font-medium text-background transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] outline-none after:absolute after:-inset-x-0.5 after:-inset-y-1.5 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 enabled:active:scale-[0.97] disabled:pointer-events-none disabled:opacity-0"
          >
            Adicionar
          </button>
        </div>

        <AnimatePresence initial={false} mode="wait">
          {visibleNote ? (
            <m.p
              key={visibleNote}
              aria-hidden
              initial={grow}
              animate={{ ...shown, transition: into }}
              exit={{ ...grow, transition: out }}
              className="overflow-hidden text-xs text-muted-foreground"
            >
              {visibleNote}
            </m.p>
          ) : null}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {value.length > 0 ? (
            <m.div
              key="list"
              initial={grow}
              animate={{ ...shown, transition: into }}
              exit={{ ...grow, transition: out }}
              // Room around the clipped box so focus rings are not cut off.
              className="-m-1 overflow-hidden p-1"
            >
              <div className="flex items-center justify-between pb-1.5 text-xs text-muted-foreground">
                <span>
                  <span className="font-mono tabular-nums">{value.length}</span>{" "}
                  {value.length === 1 ? "pessoa" : "pessoas"}
                </span>
                {value.length >= 2 ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={clear}
                    className="-mr-1.5 h-6 rounded-md px-1.5 transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
                  >
                    Limpar
                  </button>
                ) : null}
              </div>

              <div className="overflow-hidden rounded-lg border bg-card">
                <ul aria-label="Pessoas a convidar" className="-mt-px">
                  <AnimatePresence initial={false}>
                    {value.map((email, index) => {
                      const valid = isValidEmail(email)

                      return (
                        <m.li
                          key={email}
                          initial={grow}
                          animate={{ ...shown, transition: into }}
                          exit={{ ...grow, transition: out }}
                          className="group overflow-hidden"
                        >
                          {/* The hairline is each row's own top edge; the
                              card's overflow clips the first one. */}
                          <div className="flex min-h-11 items-center gap-3 border-t py-1.5 pr-1.5 pl-3">
                            <span
                              aria-hidden
                              className={cn(
                                "flex size-7 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs text-muted-foreground uppercase",
                                !valid && "bg-destructive/10 text-destructive"
                              )}
                            >
                              {email.charAt(0)}
                            </span>
                            <div className="flex min-w-0 flex-1 flex-col">
                              <span
                                title={email}
                                className="truncate text-sm leading-5"
                              >
                                {email}
                              </span>
                              {valid ? null : (
                                <span className="text-xs leading-4 text-destructive">
                                  E-mail inválido
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              aria-label={`Remover ${email}`}
                              disabled={disabled}
                              ref={(node) => {
                                if (node) removeButtons.current.set(email, node)
                                else removeButtons.current.delete(email)
                              }}
                              onClick={() => remove(email, index)}
                              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[color,background-color,opacity] duration-150 outline-none hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100"
                            >
                              <IconX aria-hidden className="size-4" />
                            </button>
                          </div>
                        </m.li>
                      )
                    })}
                  </AnimatePresence>
                </ul>
              </div>
            </m.div>
          ) : null}
        </AnimatePresence>
      </div>
      <output className="sr-only">{announcement}</output>
    </LazyMotion>
  )
}
