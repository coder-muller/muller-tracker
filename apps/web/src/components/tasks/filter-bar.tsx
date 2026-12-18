import {
  memo,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from "react"
import { IconSearch, IconX } from "@tabler/icons-react"

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { cn } from "@workspace/ui/lib/utils"

import { Kbd, PriorityIcon, StatusIcon } from "@/components/tasks/glyphs"
import {
  DEFAULT_STATUSES,
  PRIORITY_LABEL,
  STATUS_LABEL,
  TASK_PRIORITIES,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/tasks/shared"
import type { Trilho, useTrilhoNav } from "@/lib/tasks/use-trilho"
import {
  activeFilterCount,
  isDefaultFilter,
  togglePriority,
  toggleStatus,
} from "@/lib/tasks/view"

/** What the screen can ask of the bar: the keys `/` and `F` land here. */
export type FilterBarHandle = {
  focusSearch: () => void
  openFilters: () => void
}

/** The menu lists the statuses that start checked first, then the rest. */
const MENU_STATUSES: readonly TaskStatus[] = [
  "review",
  "doing",
  "todo",
  "approved",
  "done",
]

/**
 * The menu eases in with the app's strong ease-out, from the button's corner:
 * a 3% scale and a fade, no slide. (The shared menu's own slide is zeroed.)
 */
const MENU_MOTION: CSSProperties & Record<`--tw-${string}`, string> = {
  "--tw-enter-scale": "0.97",
  "--tw-exit-scale": "0.97",
  "--tw-enter-translate-y": "0",
  "--tw-exit-translate-y": "0",
  animationDuration: "140ms",
  animationTimingFunction: "var(--ease-out-strong)",
}

const ROW =
  "h-[30px] gap-[9px] rounded-[7px] px-2 py-0 text-[13px] focus:bg-foreground/[0.045] max-md:h-11 max-md:text-[15px]"
const COUNT =
  "ml-auto text-xs text-muted-foreground/80 tabular-nums max-md:text-[13px]"
const SECTION =
  "flex h-7 items-center px-2 py-0 text-[11.5px] text-muted-foreground/80"

/** Three lines, each shorter than the one above: what the button narrows. */
function FilterIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden
      className={className}
    >
      <path d="M4 7h16M7 12h10M10 17h4" />
    </svg>
  )
}

/**
 * The one bar under the pane title: the search on the left, bare (no border,
 * no ring, no fill, not even while typing; only the magnifier turns darker),
 * and the button of the filters on the right. Typing filters the list at
 * once; `/` jumps to the search, `Esc` empties it and leaves, `F` opens the
 * filters. The menu is the shared one, so arrows, Space and Esc work in it.
 */
const FilterBar = memo(function FilterBar({
  ref,
  query,
  onQueryChange,
  statuses,
  priorities,
  statusCounts,
  priorityCounts,
  resultCount,
  onFiltersChange,
}: {
  ref?: Ref<FilterBarHandle>
  query: string
  /** `flush`: the URL follows right away (clearing is not typing). */
  onQueryChange: (value: string, flush?: boolean) => void
  statuses: readonly TaskStatus[]
  priorities: readonly TaskPriority[]
  statusCounts: Record<TaskStatus, number>
  priorityCounts: Record<TaskPriority, number>
  /** How many tasks the list shows, for the screen reader. */
  resultCount: number
  onFiltersChange: (next: {
    statuses: readonly TaskStatus[]
    priorities: readonly TaskPriority[]
  }) => void
}) {
  const input = useRef<HTMLInputElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  // Opened with F, the first row is the one under the cursor (a click leaves
  // the focus to the menu, which is what the pointer expects).
  const byKey = useRef(false)
  const count = activeFilterCount(statuses, priorities)
  const atDefault = isDefaultFilter(statuses, priorities)
  const filled = query !== ""

  useImperativeHandle(
    ref,
    () => ({
      focusSearch: () => {
        input.current?.focus()
        input.current?.select()
      },
      openFilters: () => {
        byKey.current = true
        setOpen(true)
      },
    }),
    []
  )

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape") return
    event.preventDefault()
    if (filled) onQueryChange("", true)
    event.currentTarget.blur()
  }

  return (
    <div className="flex h-[44px] shrink-0 items-center gap-2 border-b pr-2 pl-4 max-md:h-12">
      <label
        data-filled={filled || undefined}
        className="group/search flex h-full min-w-0 flex-1 cursor-text items-center gap-2 text-muted-foreground/80"
      >
        <IconSearch
          stroke={1.8}
          aria-hidden
          className="size-[15px] shrink-0 transition-colors duration-120 group-focus-within/search:text-foreground"
        />
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Buscar tarefas"
          aria-label="Buscar tarefas"
          aria-keyshortcuts="/"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          className="h-full min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-[13.5px] text-foreground caret-foreground shadow-none ring-0 outline-none placeholder:text-muted-foreground/80 focus:ring-0 focus:outline-none focus-visible:ring-0 max-md:text-[16px] [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
        />
        <Kbd
          aria-hidden
          className="transition-opacity duration-120 group-focus-within/search:opacity-0 group-data-filled/search:opacity-0 [@media(hover:none)]:hidden"
        >
          /
        </Kbd>
        {filled ? (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => {
              onQueryChange("", true)
              input.current?.focus()
            }}
            className="grid size-[22px] shrink-0 place-items-center rounded-[5px] text-muted-foreground/80 outline-none focus-visible:ring-2 focus-visible:ring-ring/60 max-md:size-8 hover:[@media(hover:hover)]:bg-foreground/5 hover:[@media(hover:hover)]:text-foreground"
          >
            <IconX className="size-[13px]" aria-hidden />
          </button>
        ) : null}
      </label>
      <output className="sr-only">
        {filled
          ? resultCount === 0
            ? "Nenhuma tarefa"
            : resultCount === 1
              ? "1 tarefa"
              : `${resultCount} tarefas`
          : ""}
      </output>

      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          ref={trigger}
          title="Filtros (F)"
          aria-keyshortcuts="F"
          aria-label={
            count === 0
              ? "Filtros"
              : `Filtros, ${count === 1 ? "1 ativo" : `${count} ativos`}`
          }
          data-active={count > 0 || undefined}
          className={cn(
            "flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] px-2 text-[13px] whitespace-nowrap text-muted-foreground outline-none select-none",
            "transition-[background-color,color,scale] duration-120 focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.97]",
            "data-popup-open:bg-foreground/[0.045] data-popup-open:text-foreground data-active:bg-foreground/[0.045] data-active:text-foreground hover:[@media(hover:hover)]:bg-foreground/[0.045] hover:[@media(hover:hover)]:text-foreground",
            "max-md:h-10 max-md:min-w-10 max-md:justify-center"
          )}
        >
          <FilterIcon className="size-[15px] shrink-0" />
          <span className="max-md:hidden">Filtros</span>
          {count > 0 ? (
            <span className="grid h-[17px] min-w-[17px] place-items-center rounded-full bg-foreground px-[5px] text-[10.5px] leading-none font-semibold text-background tabular-nums">
              {count}
            </span>
          ) : null}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={6}
          style={MENU_MOTION}
          finalFocus={trigger}
          className="w-62 rounded-xl"
          ref={(popup) => {
            if (!popup || !byKey.current) return
            byKey.current = false
            requestAnimationFrame(() =>
              popup
                .querySelector<HTMLElement>("[role=menuitemcheckbox]")
                ?.focus({ preventScroll: true })
            )
          }}
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className={SECTION}>Status</DropdownMenuLabel>
            {MENU_STATUSES.map((status) => (
              <DropdownMenuCheckboxItem
                key={status}
                checked={statuses.includes(status)}
                onCheckedChange={() =>
                  onFiltersChange({
                    statuses: toggleStatus(statuses, status),
                    priorities,
                  })
                }
                className={ROW}
              >
                <StatusIcon status={status} />
                {STATUS_LABEL[status]}
                <span className={COUNT}>{statusCounts[status]}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel className={SECTION}>
              Prioridade
            </DropdownMenuLabel>
            {TASK_PRIORITIES.map((priority) => (
              <DropdownMenuCheckboxItem
                key={priority}
                checked={priorities.includes(priority)}
                onCheckedChange={() =>
                  onFiltersChange({
                    statuses,
                    priorities: togglePriority(priorities, priority),
                  })
                }
                className={ROW}
              >
                <PriorityIcon priority={priority} />
                {PRIORITY_LABEL[priority]}
                <span className={COUNT}>{priorityCounts[priority]}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={atDefault}
            onClick={() =>
              onFiltersChange({
                statuses: [...DEFAULT_STATUSES],
                priorities: [],
              })
            }
            className={cn(ROW, "text-muted-foreground")}
          >
            Limpar filtros
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
})

/** The bar wired to the Trilho: its search, its filters, its counts. */
export function TrilhoFilterBar({
  ref,
  trilho,
  nav,
}: {
  ref?: Ref<FilterBarHandle>
  trilho: Trilho
  nav: ReturnType<typeof useTrilhoNav>
}) {
  return (
    <FilterBar
      ref={ref}
      query={trilho.query}
      onQueryChange={trilho.setQuery}
      statuses={trilho.statuses}
      priorities={trilho.priorities}
      statusCounts={trilho.statusCounts}
      priorityCounts={trilho.priorityCounts}
      resultCount={trilho.view.rows.length}
      onFiltersChange={(next) => void nav.setFilters(next)}
    />
  )
}
