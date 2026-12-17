import { memo } from "react"

import { cn } from "@workspace/ui/lib/utils"

import { StatusIcon } from "@/components/tasks/glyphs"
import {
  DEFAULT_STATUSES,
  STATUS_LABEL,
  STATUS_ORDER,
  type TaskStatus,
} from "@/lib/tasks/shared"
import { isDefaultStatuses } from "@/lib/tasks/view"

/**
 * Status chips: each one a toggle with its count. Aprovado and Concluído start
 * off, so the list is what is still open; turning every chip off shows them
 * all. The labels fold into the counts when the column is narrow (a container
 * query, so it follows the panel and not the window).
 */
export const StatusFilter = memo(function StatusFilter({
  counts,
  value,
  onChange,
}: {
  counts: Record<TaskStatus, number>
  value: readonly TaskStatus[]
  onChange: (value: TaskStatus[]) => void
}) {
  const changed = !isDefaultStatuses(value)
  return (
    <div className="@container shrink-0">
      <div className="flex h-12 [scrollbar-width:none] items-center gap-1 overflow-x-auto px-3 max-md:h-14 max-md:px-4">
        {STATUS_ORDER.map((status) => {
          const on = value.includes(status)
          const count = counts[status]
          return (
            <button
              key={status}
              type="button"
              aria-pressed={on}
              aria-label={`${STATUS_LABEL[status]}, ${count}`}
              title={STATUS_LABEL[status]}
              onClick={() =>
                onChange(
                  on
                    ? value.filter((item) => item !== status)
                    : [...value, status]
                )
              }
              className={cn(
                "flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs whitespace-nowrap transition-[background-color,border-color,color] duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 max-md:h-9 max-md:px-3",
                on
                  ? "border-foreground/15 bg-foreground/[0.06] text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              )}
            >
              <StatusIcon status={status} className="size-3" />
              <span className="@max-[560px]:hidden">
                {STATUS_LABEL[status]}
              </span>
              <span
                className={cn(
                  "tabular-nums",
                  on ? "text-muted-foreground" : "text-muted-foreground/70"
                )}
              >
                {count}
              </span>
            </button>
          )
        })}
        {changed ? (
          <button
            type="button"
            onClick={() => onChange([...DEFAULT_STATUSES])}
            className="ml-1 shrink-0 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          >
            Limpar
          </button>
        ) : null}
      </div>
    </div>
  )
})
