import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type FormEvent,
  type ReactNode,
} from "react"
import {
  IconCopy,
  IconExternalLink,
  IconGitPullRequest,
  IconLinkOff,
  IconPencil,
} from "@tabler/icons-react"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@workspace/ui/components/context-menu"
import { cn } from "@workspace/ui/lib/utils"

import { Kbd, PROP_CHIP } from "@/components/tasks/glyphs"
import { PrCardTrigger, PrHoverCard } from "@/components/tasks/pr-hover-card"
import { ChecksDot, PrGlyph } from "@/components/tasks/pr-glyphs"
import { copyText } from "@/components/tasks/task-menus"
import { prStatusOf, useRefreshTaskPr, useTaskPr } from "@/lib/github/queries"
import { parsePr, prParts } from "@/lib/tasks/links"
import { toast } from "@/lib/toast"

const INVALID = "Isso não parece um PR do GitHub"

/** The field's shake when what was typed is not a PR (WAAPI: it restarts at once). */
function shake(element: HTMLElement | null) {
  if (!element) return
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  element.animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-3px)", offset: 0.2 },
      { transform: "translateX(3px)", offset: 0.4 },
      { transform: "translateX(-2px)", offset: 0.6 },
      { transform: "translateX(1px)", offset: 0.8 },
      { transform: "translateX(0)" },
    ],
    { duration: 300, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
  )
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs">{children}</span>
}

/** "owner/repo #14" for the toast; the chip itself shows the repo only. */
function prLabel(url: string) {
  const parts = prParts(url)
  return parts ? `${parts.owner}/${parts.repo} #${parts.number}` : url
}

/**
 * The task's PR, with no editor beside it. With none, a quiet "Vincular PR"
 * turns into a field in place; with one, a link to GitHub whose right-click
 * menu opens it, copies it, swaps it or removes it. Pasting a PR link
 * anywhere in the open task links it at once. Every change says so in a
 * toast with "Desfazer".
 */
export function PrChip({
  taskId,
  url,
  onSave,
  disabled,
  canReview = false,
}: {
  taskId: string
  /** The task waits for review or merge: its card offers "Já revisei as mudanças". */
  canReview?: boolean
  url: string | null
  onSave: (url: string | null) => void
  disabled?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [invalid, setInvalid] = useState(false)
  const [fresh, setFresh] = useState(false)
  // With the GitHub App the chip shows the PR's state and checks; without it,
  // or without an installation, there is no status and the chip is as it was.
  const prQuery = useTaskPr(taskId, url)
  const status = prStatusOf(prQuery.data)
  const refreshStatus = useRefreshTaskPr()
  const root = useRef<HTMLSpanElement>(null)
  const field = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // Set when the menu asks to swap the link: the field opens once the menu
  // has finished closing, so focus is not fought over.
  const swapAfterClose = useRef(false)
  // The url the chip will show once the field has closed; set when focus
  // should go back to it (the save lands a moment after the field closes).
  const refocus = useRef<{ url: string | null } | null>(null)

  function commit(next: string | null) {
    const before = url
    // From the field, focus goes back to the chip it became.
    // Removing the link leaves "Vincular PR" in its place: focus follows it.
    refocus.current = editing || next === null ? { url: next } : null
    setEditing(false)
    setInvalid(false)
    if (next === before) return
    onSave(next)
    setFresh(next !== null)
    const message =
      next === null ? (
        "Vínculo removido"
      ) : before ? (
        <span>
          PR trocado: <Mono>{prLabel(next)}</Mono>
        </span>
      ) : (
        <span>
          PR vinculado: <Mono>{prLabel(next)}</Mono>
        </span>
      )
    toast(message, {
      duration: 6000,
      action: {
        label: "Desfazer",
        onClick: () => {
          setFresh(false)
          onSave(before)
        },
      },
    })
  }

  function open(initial: string) {
    setDraft(initial)
    setInvalid(false)
    setEditing(true)
  }

  function close(returnFocus: boolean) {
    refocus.current = returnFocus ? { url } : null
    setEditing(false)
    setInvalid(false)
    setDraft("")
  }

  function reject() {
    setDraft("")
    setInvalid(true)
    shake(field.current)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const next = parsePr(draft)
    if (draft.trim() === "") close(true)
    else if (next) commit(next)
    else reject()
  }

  // Esc or a click outside gives the chip back as it was.
  function onFieldBlur() {
    // Switching windows blurs the field too; that is not a click outside.
    if (document.hasFocus()) close(false)
  }

  function onFieldPaste(event: ReactClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text/plain")
    const next = parsePr(text)
    if (next) {
      event.preventDefault()
      commit(next)
    } else if (text.trim() !== "" && draft === "") {
      event.preventDefault()
      reject()
    }
  }

  // "Trocar link…" opens the field with the address selected.
  useEffect(() => {
    if (editing) input.current?.select()
  }, [editing])

  // After the field closes by keyboard, focus goes back to the chip.
  useEffect(() => {
    if (editing || refocus.current?.url !== url) return undefined
    refocus.current = null
    const focusChip = () =>
      root.current?.querySelector<HTMLElement>("a, button")?.focus()
    focusChip()
    // A closing menu hands focus back to the element it opened from, which is gone: claim it after.
    const frame = requestAnimationFrame(focusChip)
    return () => cancelAnimationFrame(frame)
  }, [editing, url])

  // Paste a PR anywhere in the task, except where text is being typed.
  const linkPasted = useEffectEvent((next: string) => commit(next))
  useEffect(() => {
    if (disabled) return undefined
    function onPaste(event: ClipboardEvent) {
      const target = event.target
      if (target instanceof HTMLElement) {
        if (target.isContentEditable) return
        if (target.closest("input, textarea, select, [role='dialog']")) return
      }
      const next = parsePr(event.clipboardData?.getData("text/plain") ?? "")
      if (!next) return
      event.preventDefault()
      linkPasted(next)
    }
    document.addEventListener("paste", onPaste)
    return () => document.removeEventListener("paste", onPaste)
  }, [disabled])

  const number = url ? prParts(url)?.number : null
  const repo = url ? prParts(url)?.repo : null

  if (editing) {
    return (
      <span ref={root} className="flex max-w-full items-center">
        <form
          ref={field}
          onSubmit={submit}
          className="flex h-7 w-[300px] max-w-full animate-grow-in items-center gap-1.5 rounded-md bg-muted pr-1 pl-2 focus-within:ring-2 focus-within:ring-ring/40 motion-reduce:animate-none max-md:h-9"
        >
          <IconGitPullRequest className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just asked for the field
            autoFocus
            ref={input}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              setInvalid(false)
            }}
            onBlur={onFieldBlur}
            onPaste={onFieldPaste}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault()
                event.stopPropagation()
                close(true)
              }
            }}
            placeholder={invalid ? INVALID : "Cole o link do PR…"}
            aria-label="Link do PR"
            aria-invalid={invalid || undefined}
            inputMode="url"
            enterKeyHint="go"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className={cn(
              "h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-[13px]",
              invalid && "placeholder:text-destructive"
            )}
          />
          <Kbd className="mr-1 max-md:hidden">esc</Kbd>
          <span role="alert" className="sr-only">
            {invalid ? INVALID : ""}
          </span>
        </form>
      </span>
    )
  }

  if (!url) {
    return (
      <span ref={root} className="flex items-center">
        <button
          type="button"
          disabled={disabled}
          onClick={() => open("")}
          className={cn(PROP_CHIP, "disabled:pointer-events-none")}
        >
          <IconGitPullRequest className="size-3.5" />
          Vincular PR
        </button>
      </span>
    )
  }

  const link = (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      onAnimationEnd={() => setFresh(false)}
      className={cn(PROP_CHIP, "text-foreground", fresh && "animate-land")}
    >
      <PrGlyph state={status?.state ?? null} />
      {repo ?? "Pull request"}
      {number ? (
        <span className="font-mono text-xs text-muted-foreground">
          #{number}
        </span>
      ) : null}
      {status && (status.state === "open" || status.state === "draft") ? (
        <ChecksDot state={status.checksState} />
      ) : null}
    </a>
  )

  const menu = (
    <ContextMenu
      key={url}
      onOpenChange={(isOpen) => {
        // Looking at the menu is asking: read GitHub again, past the cache.
        if (isOpen && status) void refreshStatus(taskId, url)
      }}
      onOpenChangeComplete={(isOpen) => {
        if (isOpen || !swapAfterClose.current) return
        swapAfterClose.current = false
        open(url)
      }}
    >
      <ContextMenuTrigger
        render={status ? <PrCardTrigger render={link} /> : link}
      />
      <ContextMenuContent>
        <ContextMenuItem
          onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
        >
          <IconExternalLink />
          Abrir no GitHub
        </ContextMenuItem>
        <ContextMenuItem
          onClick={() => void copyText(url, "Link do PR copiado")}
        >
          <IconCopy />
          Copiar link
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={disabled}
          onClick={() => {
            swapAfterClose.current = true
          }}
        >
          <IconPencil />
          Trocar link…
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          disabled={disabled}
          onClick={() => commit(null)}
        >
          <IconLinkOff />
          Remover vínculo
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )

  return (
    <span ref={root} className="flex items-center">
      {status ? (
        <PrHoverCard
          status={status}
          review={canReview ? { taskId, prUrl: url } : undefined}
        >
          {menu}
        </PrHoverCard>
      ) : (
        menu
      )}
    </span>
  )
}
