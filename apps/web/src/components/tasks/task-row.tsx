import { memo, useState } from "react"
import { IconPhoto } from "@tabler/icons-react"

import { cn } from "@workspace/ui/lib/utils"

import { PriorityIcon, StatusIcon } from "@/components/tasks/glyphs"
import { Highlight } from "@/components/tasks/highlight"
import { AgentAvatar } from "@/components/agents/agent-avatar"
import { RowMenu } from "@/components/tasks/task-menus"
import { holdLines } from "@/lib/agents/avatar"
import { relativeTime } from "@/lib/tasks/format"
import type { TaskRow as Row } from "@/lib/tasks/shared"

type Props = {
  row: Row
  /** "CAL-14", or empty while the task is still being created. */
  code: string
  selected: boolean
  /** What the search box holds: the match is marked in the title and code. */
  query: string
  onSelect: (row: Row) => void
  onWarm: (row: Row) => void
}

/**
 * A row: status, title, and on the right only what earns a glance (an agent
 * at work, a print, a high priority, the code). J/K walks the list, so
 * selection moves with no animation, and memo keeps a move to two rows
 * re-rendering. Hover and focus warm the task's detail and history.
 */
export const TaskRow = memo(function TaskRow({
  row,
  code,
  selected,
  query,
  onSelect,
  onWarm,
}: Props) {
  const loud = row.priority === "urgent" || row.priority === "high"
  const pending = row.id.startsWith("tmp-")
  // The avatar sits inside the button, so it cannot take focus itself: the
  // row's keyboard focus opens its tooltip instead.
  const [focused, setFocused] = useState(false)
  const button = (
    <button
      type="button"
      data-selected={selected || undefined}
      aria-current={selected || undefined}
      onClick={() => onSelect(row)}
      onPointerEnter={() => onWarm(row)}
      onFocus={(event) => {
        onWarm(row)
        setFocused(event.currentTarget.matches(":focus-visible"))
      }}
      onBlur={() => setFocused(false)}
      className={cn(
        "group/row flex h-9 w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] outline-none select-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:ring-1 data-[popup-open]:ring-foreground/20 data-[popup-open]:ring-inset data-[selected]:bg-muted max-md:h-auto max-md:min-h-14 max-md:py-2.5 max-md:text-[15px]",
        pending && "opacity-60"
      )}
    >
      <StatusIcon status={row.status} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            "truncate",
            row.status === "done" &&
              "text-muted-foreground line-through decoration-muted-foreground/40"
          )}
        >
          <Highlight text={row.title} query={query} />
        </span>
        <span className="truncate text-xs text-muted-foreground md:hidden">
          {code ? (
            <>
              <Highlight text={code} query={query} code />
              {" · "}
            </>
          ) : null}
          {relativeTime(row.updatedAt)}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
        <span className="flex size-[18px] items-center justify-center max-md:contents">
          {row.working ? (
            <AgentAvatar
              name={row.claimedByName ?? "Agente"}
              avatar={row.claimedByAvatar}
              size={18}
              working
              open={focused}
              label={holdLines({
                name: row.claimedByName ?? "Agente",
                claimedAt: row.claimedAt,
                lastSignalAt: row.lastSignalAt,
              })}
            />
          ) : null}
        </span>
        <span
          className="flex size-3.5 items-center justify-center max-md:contents"
          aria-hidden={row.imageCount > 0 ? undefined : true}
        >
          {row.imageCount > 0 ? (
            <IconPhoto aria-label="Tem print" className="size-3.5" />
          ) : null}
        </span>
        <span
          className="flex size-3.5 items-center justify-center max-md:contents"
          aria-hidden={loud ? undefined : true}
        >
          {loud ? <PriorityIcon priority={row.priority} /> : null}
        </span>
        <span
          style={{ width: "calc(var(--code-chars, 0) * 1ch)" }}
          className="text-left font-mono text-[11px] tabular-nums max-md:hidden"
        >
          <Highlight text={code} query={query} code />
        </span>
      </span>
    </button>
  )
  // A task still being created has no code, link or branch to hand over yet.
  if (pending || !code) return button
  return (
    <RowMenu
      trigger={button}
      row={row}
      code={code}
      projectKey={code.slice(0, code.lastIndexOf("-"))}
    />
  )
})
