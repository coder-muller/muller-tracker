import { useId, useRef, useState, type ReactNode } from "react"
import { IconChevronDown } from "@tabler/icons-react"
import type { MergeMethod, PrStatus } from "api/github-shared"

import { buttonVariants } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import { Kbd } from "@/components/tasks/glyphs"
import { CheckGlyph } from "@/components/tasks/pr-glyphs"
import { PrCardTrigger, PrHoverCard } from "@/components/tasks/pr-hover-card"
import {
  canAcceptHead,
  ReviewedButton,
  type ReviewTarget,
} from "@/components/tasks/reviewed-button"
import {
  blockerLabel,
  blockerText,
  mainLabel,
  mergeBlockReason,
  methodFor,
  methodLabel,
  NO_METHOD,
  type MergeAccess,
  type PrBlockerOfPr,
  type ReviewAction,
} from "@/lib/github/review"

const METHOD_HELP: Record<MergeMethod, string> = {
  merge: "Todos os commits entram, com um commit de merge.",
  squash: "Um commit só, com o título do PR.",
  rebase: "Os commits entram em linha, sem commit de merge.",
}

const FOCUS =
  "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

/** A label that fades in when it changes, never on first render. */
function SwapLabel({ text }: { text: string }) {
  const [first] = useState(text)
  return (
    <span key={text} className={cn(text !== first && "animate-quiet-fade")}>
      {text}
    </span>
  )
}

/** One line of the menu: what it does, why it cannot, and its key. */
function MenuLine({
  title,
  detail,
  keys,
}: {
  title: ReactNode
  detail?: ReactNode
  keys?: string
}) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="font-medium">{title}</span>
        {detail ? (
          <span className="text-xs leading-snug text-pretty text-muted-foreground">
            {detail}
          </span>
        ) : null}
      </span>
      {keys ? (
        <Kbd
          aria-hidden
          className="mt-px shrink-0 max-sm:hidden pointer-coarse:hidden"
        >
          {keys}
        </Kbd>
      ) : null}
    </>
  )
}

const ITEM = "items-start gap-2.5 rounded-lg py-2 pr-9 pl-2.5"

/**
 * The review's main action with its menu: "Aprovar" or "Aprovar e fazer merge"
 * (and, once approved, "Fazer merge e concluir"), the merge method, and
 * "Concluir sem merge". The main button shows the last action chosen.
 */
export function ReviewSplit({
  approved,
  action,
  onActionChange,
  access,
  status,
  method,
  onMethodChange,
  busy,
  locked,
  onRun,
  onCompleteWithoutMerge,
}: {
  approved: boolean
  /** What the main button does now (already forced to "approve" without merge access). */
  action: ReviewAction
  onActionChange: (action: ReviewAction) => void
  access: MergeAccess
  status: PrStatus
  /** The method picked for this merge; null uses the workspace's. */
  method: MergeMethod | null
  onMethodChange: (method: MergeMethod) => void
  /** A merge is on its way (the main button says so). */
  busy: boolean
  /** Any review action is on its way: nothing is clickable until it settles. */
  locked: boolean
  onRun: () => void
  onCompleteWithoutMerge: () => void
}) {
  const [open, setOpen] = useState(false)
  const mainButton = useRef<HTMLButtonElement>(null)
  // Set when an action was picked: once the menu has closed, focus goes to the main button.
  const focusMainAfterClose = useRef(false)
  // The reason a merge waits, said to screen readers by the disabled controls.
  const reasonId = useId()
  const merges = approved || action === "merge"
  const used = methodFor(status, method)
  const mergeReason = mergeBlockReason(access, used)
  const mergeBlocked = mergeReason !== null
  const mainDisabled = locked || (merges && mergeBlocked)
  const label = mainLabel({ approved, action })
  const mergeDetail =
    mergeReason ??
    (used
      ? `${approved ? "Faz" : "Aprova, faz"} merge com ${methodLabel(used).toLowerCase()} e conclui${approved ? " a tarefa" : ""}.`
      : NO_METHOD)

  return (
    <div
      data-busy={busy || undefined}
      className="inline-flex max-sm:flex-1 max-sm:*:first:flex-1"
    >
      <button
        ref={mainButton}
        type="button"
        disabled={mainDisabled}
        onClick={onRun}
        title={merges && mergeReason ? mergeReason : undefined}
        aria-describedby={merges && mergeReason ? reasonId : undefined}
        className={cn(
          buttonVariants(),
          "h-9 gap-2 rounded-r-none px-3 data-[busy]:cursor-progress max-sm:h-11",
          FOCUS
        )}
        data-busy={busy || undefined}
      >
        {busy ? (
          <>
            <Spinner className="size-3.5" />
            <span>Fazendo merge…</span>
          </>
        ) : (
          <>
            <SwapLabel text={label} />
            <Kbd
              aria-hidden
              tone="primary"
              className="max-sm:hidden pointer-coarse:hidden"
            >
              {merges ? "⌘⇧↵" : "⌘↵"}
            </Kbd>
          </>
        )}
      </button>
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(isOpen) => {
          if (isOpen || !focusMainAfterClose.current) return
          focusMainAfterClose.current = false
          mainButton.current?.focus()
        }}
      >
        <DropdownMenuTrigger
          disabled={locked}
          aria-label="Mais opções de revisão"
          className={cn(
            buttonVariants(),
            "h-9 w-8 rounded-l-none px-0 shadow-[inset_1px_0_0_color-mix(in_oklch,var(--primary-foreground)_22%,transparent)] max-sm:h-11 max-sm:w-10",
            FOCUS
          )}
        >
          <IconChevronDown aria-hidden className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          side="top"
          sideOffset={8}
          className="w-[min(23rem,calc(100vw-1.5rem))] rounded-xl p-1"
        >
          <DropdownMenuRadioGroup
            value={action}
            onValueChange={(value) => {
              onActionChange(value === "approve" ? "approve" : "merge")
              focusMainAfterClose.current = true
              setOpen(false)
            }}
          >
            {approved ? null : (
              <DropdownMenuRadioItem value="approve" className={ITEM}>
                <MenuLine
                  title="Aprovar"
                  detail="Só aprova. O merge fica para depois."
                  keys="⌘↵"
                />
              </DropdownMenuRadioItem>
            )}
            <DropdownMenuRadioItem
              value="merge"
              disabled={mergeBlocked}
              aria-describedby={mergeReason ? reasonId : undefined}
              className={ITEM}
            >
              <MenuLine
                title={
                  approved ? "Fazer merge e concluir" : "Aprovar e fazer merge"
                }
                detail={mergeDetail}
                keys="⌘⇧↵"
              />
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          {approved ? (
            <DropdownMenuItem
              className={cn(ITEM, "pr-2.5")}
              onClick={() => {
                focusMainAfterClose.current = true
                onCompleteWithoutMerge()
              }}
            >
              <MenuLine
                title="Concluir sem merge"
                detail="Para quando o merge já foi feito no GitHub."
              />
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-2.5 py-1.5">
              Método de merge
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={used ?? ""}
              onValueChange={(value) => {
                const next = status.allowedMethods.find(
                  (candidate) => candidate === value
                )
                if (next) onMethodChange(next)
              }}
            >
              {status.allowedMethods.map((candidate) => (
                <DropdownMenuRadioItem
                  key={candidate}
                  value={candidate}
                  closeOnClick={false}
                  className={ITEM}
                >
                  <MenuLine
                    title={methodLabel(candidate)}
                    detail={METHOD_HELP[candidate]}
                  />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {mergeReason ? (
        <span id={reasonId} className="sr-only">
          {mergeReason}
        </span>
      ) : null}
    </div>
  )
}

/**
 * Why the merge waits, in two words, beside the buttons. It opens the same
 * card as the chip: the checks and the sentence that says what to do.
 */
export function ReasonButton({
  status,
  blocker,
  review,
}: {
  status: PrStatus
  blocker: PrBlockerOfPr
  /** Where "Já revisei as mudanças" applies; none outside a task waiting for review or merge. */
  review: ReviewTarget | undefined
}) {
  const [open, setOpen] = useState(false)
  const sentenceId = useId()
  const cardId = useId()
  return (
    <>
      <PrHoverCard
        status={status}
        open={open}
        onOpenChange={setOpen}
        contentId={cardId}
        review={review}
      >
        <PrCardTrigger
          render={
            <button
              type="button"
              aria-describedby={sentenceId}
              onClick={() => setOpen(true)}
              className={cn(
                "flex h-9 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground transition-[background-color,color] duration-150 hover:bg-muted hover:text-foreground max-sm:h-11 max-sm:w-full max-sm:justify-start",
                FOCUS
              )}
            >
              <CheckGlyph
                tone={blocker.code === "checks_pending" ? "run" : "fail"}
              />
              {blockerLabel(blocker)}
            </button>
          }
        />
      </PrHoverCard>
      {/* Reachable by keyboard: the card itself only opens on hover or focus of the reason. */}
      {review && blocker.code === "head_moved" && canAcceptHead(status) ? (
        <ReviewedButton target={review} status={status} />
      ) : null}
      {/* The sentence the card shows, heard even while the card is closed. */}
      <span id={sentenceId} className="sr-only">
        {blockerText(blocker)}
      </span>
    </>
  )
}
