import { memo, useEffect, useMemo, useState } from "react"
import {
  IconChevronRight,
  IconClockPause,
  IconLayoutSidebarRightCollapse,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { PANE_HEADER } from "@/components/tasks/glyphs"
import { Markdown } from "@/components/tasks/markdown"
import { clientName, holdLines } from "@/lib/agents/avatar"
import { describeEvent, relativeTime } from "@/lib/tasks/format"
import { markSeen } from "@/lib/tasks/local"
import { useAddComment } from "@/lib/tasks/mutations"
import { useTaskDetail, useTaskEvents } from "@/lib/tasks/queries"
import type { TaskEvent } from "@/lib/tasks/shared"

/**
 * Who holds the task now, as plain strings so memo keeps the entries still.
 * Only the holder's own entries get the tooltip; `holderLabel` holds its
 * lines joined with newlines.
 */
type Holder = { holderName: string | null; holderLabel: string }

function Avatar({ event, holder }: { event: TaskEvent; holder: Holder }) {
  if (event.actorType === "agent") {
    const label =
      holder.holderName === event.actorName
        ? holder.holderLabel.split("\n")
        : undefined
    return (
      <AgentAvatar
        name={event.actorName}
        avatar={event.actorAvatar}
        size={20}
        className="rounded-[28%] ring-4 ring-sidebar"
        label={label}
      />
    )
  }
  if (event.actorType === "system") {
    return (
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground ring-4 ring-sidebar">
        <IconClockPause className="size-3" />
      </span>
    )
  }
  return (
    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-semibold ring-4 ring-sidebar">
      {event.actorName.trim().charAt(0).toLocaleUpperCase("pt-BR")}
    </span>
  )
}

const EventItem = memo(function EventItem({
  event,
  holderName,
  holderLabel,
}: {
  event: TaskEvent
  holderName: string | null
  holderLabel: string
}) {
  const pending = event.id.startsWith("tmp-")
  const client =
    event.actorType === "agent" ? clientName(event.actorClient) : null
  const system = event.actorType === "system"
  return (
    <li
      className={cn(
        "relative flex items-start gap-3 text-[13px]",
        pending && "opacity-60"
      )}
    >
      <Avatar event={event} holder={{ holderName, holderLabel }} />
      <span className="flex min-w-0 flex-1 flex-col gap-1 pt-px">
        <span className="text-pretty">
          {system ? null : (
            <span className="font-medium">{event.actorName} </span>
          )}
          <span className="text-muted-foreground">{describeEvent(event)}</span>
        </span>
        {event.body ? (
          <Markdown
            source={event.body}
            className="rounded-lg border bg-card px-3 py-2 text-[13px] leading-relaxed"
          />
        ) : null}
        <span className="text-xs text-muted-foreground/70">
          {pending ? "enviando…" : relativeTime(event.createdAt)}
          {client ? ` · via ${client}` : ""}
        </span>
      </span>
    </li>
  )
})

const MORE_SKELETON = [0, 1, 2]

/**
 * The task's history as a panel on the right, a column like the others:
 * resizable, remembered, toggled by the clock button or H. Newest on top, so
 * "what is happening now" is read first; the comment box sits above it.
 * Older entries load as you scroll: 50 first, then 20 at a time (cursor
 * pages). While it is open, everything that arrives is seen.
 */
export function HistoryPanel({
  taskId,
  onClose,
  onBack,
}: {
  taskId: string
  onClose: () => void
  onBack?: () => void
}) {
  const events = useTaskEvents(taskId, true)
  const detail = useTaskDetail(taskId).data
  const total = detail?.eventCount
  const holderClaim = detail?.working ? detail.claim : null
  const holderName = holderClaim?.name ?? null
  const holderLabel = holderClaim
    ? holdLines({
        name: holderClaim.name,
        claimedAt: holderClaim.claimedAt,
        lastSignalAt: holderClaim.lastSignalAt,
      }).join("\n")
    : ""
  const comment = useAddComment()
  const [draft, setDraft] = useState("")
  // Callback refs: the observer attaches when the panel (a collapsed panel
  // mounts late) and the sentinel actually exist.
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [sentinel, setSentinel] = useState<HTMLDivElement | null>(null)

  const items = useMemo(
    () => events.data?.pages.flatMap((page) => page.items) ?? [],
    [events.data]
  )
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = events

  const newest = items.find((item) => !item.id.startsWith("tmp-"))
  useEffect(() => {
    if (newest) markSeen(taskId, newest.id)
  }, [taskId, newest])

  useEffect(() => {
    if (!root || !sentinel || !hasNextPage) return undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !isFetchingNextPage) void fetchNextPage()
      },
      { root, rootMargin: "240px 0px" }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [root, sentinel, hasNextPage, isFetchingNextPage, fetchNextPage])

  function send() {
    const body = draft.trim()
    if (!body || comment.isPending) return
    setDraft("")
    root?.scrollTo({ top: 0 })
    comment.mutate(
      { id: taskId, body },
      // A failed comment comes back to the box, unless something new was typed.
      { onError: () => setDraft((current) => current || body) }
    )
  }

  return (
    <aside
      aria-label="Histórico"
      className="flex h-full min-h-0 flex-col bg-sidebar"
    >
      <div className={cn(PANE_HEADER, "gap-2 pr-2", onBack ? "pl-2" : "pl-4")}>
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Voltar à tarefa"
            className="grid size-10 place-items-center rounded-lg text-muted-foreground active:bg-muted"
          >
            <IconChevronRight className="size-4 rotate-180" />
          </button>
        ) : null}
        <span className="text-[13px] font-medium">Histórico</span>
        {total !== undefined ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {total}
          </span>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar histórico"
          className="ml-auto grid size-8 place-items-center rounded-lg text-muted-foreground transition-[background-color,color] duration-150 hover:bg-foreground/[0.06] hover:text-foreground max-md:hidden"
        >
          <IconLayoutSidebarRightCollapse className="size-4" stroke={1.75} />
        </button>
      </div>

      <div className="border-b p-3">
        <div className="flex items-end gap-2 rounded-xl border bg-card p-1.5 pl-3 shadow-xs transition-shadow focus-within:ring-3 focus-within:ring-ring/20">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                send()
              }
            }}
            rows={1}
            maxLength={5000}
            aria-label="Comentário"
            placeholder="Comentar ou pedir um ajuste ao agente…"
            enterKeyHint="send"
            className="field-sizing-content max-h-40 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-base outline-none placeholder:text-muted-foreground md:text-[13px]"
          />
          <Button size="sm" onClick={send} disabled={!draft.trim()}>
            Enviar
          </Button>
        </div>
      </div>

      <div
        ref={setRoot}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
      >
        {events.isPending ? (
          <Rows />
        ) : events.isError && items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center text-[13px] text-muted-foreground">
            <p>Não foi possível carregar o histórico.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void events.refetch()}
            >
              Tentar de novo
            </Button>
          </div>
        ) : (
          <>
            <ol className="relative flex flex-col gap-4 before:absolute before:top-2 before:bottom-2 before:left-[9.5px] before:w-px before:bg-border">
              {items.map((item) => (
                <EventItem
                  key={item.id}
                  event={item}
                  holderName={holderName}
                  holderLabel={holderLabel}
                />
              ))}
            </ol>
            <div ref={setSentinel} className="pt-4">
              {hasNextPage ? (
                <Rows />
              ) : (
                <p className="text-center text-xs text-muted-foreground/70">
                  Início do histórico
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  )
}

function Rows() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      {MORE_SKELETON.map((index) => (
        <div key={index} className="flex items-start gap-3">
          <Skeleton className="size-5 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5 pt-0.5">
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-2.5 w-16" />
          </div>
        </div>
      ))}
    </div>
  )
}
