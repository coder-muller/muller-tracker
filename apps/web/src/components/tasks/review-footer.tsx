import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type FormEvent,
} from "react"
import { IconExternalLink, IconGitPullRequest } from "@tabler/icons-react"
import type { MergeMethod } from "api/github-shared"

import { Button } from "@workspace/ui/components/button"
import { Textarea } from "@workspace/ui/components/textarea"

import { Kbd } from "@/components/tasks/glyphs"
import { ConnectGithubDialog } from "@/components/tasks/connect-github-dialog"
import { ReasonButton, ReviewSplit } from "@/components/tasks/review-actions"
import { prStatusOf, useTaskPr } from "@/lib/github/queries"
import {
  leadBlocker,
  mergeAccess,
  methodFor,
  readReviewAction,
  SHORTCUT_LOCK_MS,
  shortcutIntent,
  storeReviewAction,
  type ReviewAction,
} from "@/lib/github/review"
import { useMergeReview } from "@/lib/github/use-merge"
import { prNumber } from "@/lib/tasks/format"
import { useCompleteTask } from "@/lib/tasks/mutations"
import type { TaskRow } from "@/lib/tasks/shared"
import { useReviewHandoff } from "@/lib/tasks/use-review-handoff"

/**
 * What the person decides once the agent is done. In "Para revisar": send it
 * back (a comment is required: it is what the next agent reads) or approve.
 * Once approved: open the PR, merge it on GitHub, then mark it done.
 */
export function ReviewFooter({ task }: { task: TaskRow }) {
  const review = useReviewHandoff()
  const complete = useCompleteTask()
  const [returning, setReturning] = useState(false)
  const [comment, setComment] = useState("")
  const [connectOpen, setConnectOpen] = useState(false)
  const [chosen, setChosen] = useState<ReviewAction>(() => readReviewAction())
  const [picked, setPicked] = useState<{
    taskId: string
    method: MergeMethod
  } | null>(null)
  const prQuery = useTaskPr(task.id, task.prUrl)
  const status = prStatusOf(prQuery.data)
  const access = mergeAccess(status)
  const merging = useMergeReview({ onReconnect: () => setConnectOpen(true) })
  const canAct = task.status === "review" || task.status === "approved"
  // An approve, a complete or a merge is on its way: nothing else may be decided.
  const busy = merging.pending || review.approving || complete.isPending
  // A second press right after a decision is not a new decision (an approval
  // flips the footer to "merge" before the person can have looked at it).
  const lockedUntil = useRef(0)
  const giveBackButton = useRef<HTMLButtonElement>(null)
  // Set when the return form is dismissed: "Devolver" gets focus back.
  const refocusGiveBack = useRef(false)
  function lock() {
    lockedUntil.current = Date.now() + SHORTCUT_LOCK_MS
  }
  // The method chosen in the menu is for this merge only: gone with the task.
  const method = picked?.taskId === task.id ? picked.method : null
  // Without merge rights the main button can only approve.
  const action: ReviewAction =
    access.kind === "ready" || access.kind === "blocked" ? chosen : "approve"

  function chooseAction(next: ReviewAction) {
    setChosen(next)
    storeReviewAction(next)
  }

  /** Approve (and finish) on GitHub, or ask to connect first. */
  async function mergeNow(approve: boolean) {
    if (!status || busy) return
    if (access.kind === "ready" && access.connect) {
      setConnectOpen(true)
      return
    }
    if (access.kind !== "ready" || methodFor(status, method) === null) return
    lock()
    await merging.merge({ task, status, method, approve })
  }

  function approveNow() {
    if (busy) return
    lock()
    review.approve(task)
  }

  function completeNow() {
    if (busy) return
    lock()
    complete.mutate({ id: task.id })
  }

  function run() {
    if (busy) return
    if (task.status === "approved") void mergeNow(false)
    else if (action === "merge") void mergeNow(true)
    else approveNow()
  }

  // ⌘↵ approves, ⌘⇧↵ approves and merges: from anywhere on the task except
  // where text is being typed.
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target
    const intent = shortcutIntent({
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      repeat: event.repeat,
      defaultPrevented: event.defaultPrevented,
      composing: event.isComposing,
      editable:
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']"
          ) !== null),
      returning,
      busy,
      locked: Date.now() < lockedUntil.current,
      status:
        task.status === "review" || task.status === "approved"
          ? task.status
          : "other",
      mergeReady:
        access.kind === "ready" &&
        status !== null &&
        methodFor(status, method) !== null,
    })
    if (!intent) return
    event.preventDefault()
    if (intent === "merge") void mergeNow(task.status !== "approved")
    else approveNow()
  })
  useEffect(() => {
    if (!canAct) return undefined
    window.addEventListener("keydown", onShortcut)
    return () => window.removeEventListener("keydown", onShortcut)
  }, [canAct])

  // Dismissing the return form gives focus back to "Devolver".
  useEffect(() => {
    if (returning || !refocusGiveBack.current) return
    refocusGiveBack.current = false
    giveBackButton.current?.focus()
  }, [returning])

  const lead = status ? leadBlocker(status.blockers) : null
  const reason =
    status && lead && access.kind === "blocked" ? (
      <ReasonButton
        status={status}
        blocker={lead}
        review={task.prUrl ? { taskId: task.id, prUrl: task.prUrl } : undefined}
      />
    ) : null
  const split =
    status && access.kind !== "unavailable" ? (
      <ReviewSplit
        approved={task.status === "approved"}
        action={action}
        onActionChange={chooseAction}
        access={access}
        status={status}
        method={method}
        onMethodChange={(next) => setPicked({ taskId: task.id, method: next })}
        busy={merging.pending}
        locked={busy}
        onRun={run}
        onCompleteWithoutMerge={completeNow}
      />
    ) : null
  const dialog = (
    <ConnectGithubDialog open={connectOpen} onOpenChange={setConnectOpen} />
  )

  if (task.status === "approved") {
    const number = task.prUrl ? prNumber(task.prUrl) : null
    return (
      <footer className="flex shrink-0 items-center gap-2 border-t bg-background px-3 py-2.5 pb-[max(env(safe-area-inset-bottom),10px)] max-sm:flex-wrap md:px-6">
        {task.prUrl ? (
          <a
            href={task.prUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="mr-auto flex h-11 min-w-0 items-center gap-1.5 rounded-md px-1 text-[13px] text-muted-foreground hover:text-foreground sm:h-9"
          >
            <IconGitPullRequest className="size-4 shrink-0" />
            <span className="truncate">
              {number ? `PR #${number}` : "Abrir o PR"}
            </span>
            <IconExternalLink className="size-3 shrink-0 opacity-60" />
          </a>
        ) : (
          <span className="mr-auto text-[13px] text-muted-foreground max-sm:hidden">
            Aprovada. Faça o merge e conclua.
          </span>
        )}
        {reason}
        {split ?? (
          <Button className="max-sm:h-11" disabled={busy} onClick={completeNow}>
            Marcar como concluída
          </Button>
        )}
        {dialog}
      </footer>
    )
  }

  if (task.status !== "review") return null

  function cancelReturn() {
    refocusGiveBack.current = true
    setReturning(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const text = comment.trim()
    if (!text) return
    review.giveBack(task, text)
    setComment("")
    setReturning(false)
  }

  return (
    <footer className="flex shrink-0 flex-col gap-2.5 border-t bg-background px-3 py-2.5 pb-[max(env(safe-area-inset-bottom),10px)] md:px-6">
      {returning ? (
        <form onSubmit={submit} className="flex flex-col gap-2.5">
          <label htmlFor="return-comment" className="text-[13px] font-medium">
            O que precisa mudar?
          </label>
          <Textarea
            id="return-comment"
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just chose to send it back
            autoFocus
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
              if (event.key === "Escape") {
                event.stopPropagation()
                cancelReturn()
              }
            }}
            placeholder="O próximo agente lê este comentário antes de recomeçar."
            enterKeyHint="send"
            rows={3}
            className="min-h-20 resize-none text-base md:text-[13px]"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              className="max-sm:h-11"
              onClick={cancelReturn}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={!comment.trim()}
              className="max-sm:h-11"
            >
              Devolver com o comentário
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-center gap-2 max-sm:flex-wrap">
          <span className="mr-auto text-[13px] text-muted-foreground max-sm:hidden">
            O agente terminou. Revise e decida.
          </span>
          {reason}
          <Button
            ref={giveBackButton}
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={busy}
            onClick={() => setReturning(true)}
          >
            Devolver
          </Button>
          {split ?? (
            <Button
              className="max-sm:h-11 max-sm:flex-1"
              disabled={busy}
              onClick={approveNow}
            >
              Aprovar
              <Kbd
                aria-hidden
                tone="primary"
                className="max-sm:hidden pointer-coarse:hidden"
              >
                ⌘↵
              </Kbd>
            </Button>
          )}
        </div>
      )}
      {dialog}
    </footer>
  )
}
