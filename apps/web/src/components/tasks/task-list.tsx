import {
  memo,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { useVirtualizer } from "@tanstack/react-virtual"

import { Skeleton } from "@workspace/ui/components/skeleton"
import { useIsMobile } from "@workspace/ui/hooks/use-mobile"

import { ProjectLogo } from "@/components/projects/project-logo"
import { Kbd, StatusIcon } from "@/components/tasks/glyphs"
import { TaskRow } from "@/components/tasks/task-row"
import {
  STATUS_LABEL,
  taskCode,
  type Project,
  type TaskRow as Row,
} from "@/lib/tasks/shared"
import type { ListItem, ListView } from "@/lib/tasks/view"

/** Beyond this many rows only the ones in view are mounted. */
const VIRTUALIZE_AFTER = 150

const ROW_HEIGHT = 36
const ROW_HEIGHT_PHONE = 60
const HEADER_HEIGHT = 32

type ListProps = {
  view: ListView
  projects: readonly Project[]
  selectedId: string | null
  onSelect: (row: Row) => void
  onWarm: (row: Row) => void
  /** What to say when nothing is in view. */
  empty: ReactNode
}

const Header = memo(function Header({
  item,
  projects,
}: {
  item: Extract<ListItem, { kind: "header" }>
  projects: ReadonlyMap<string, Project>
}) {
  const { group } = item
  const project =
    group.type === "project" ? projects.get(group.projectId) : null
  return (
    <>
      {group.type === "status" ? (
        <>
          <StatusIcon status={group.status} className="size-3" />
          <span className="text-foreground">{STATUS_LABEL[group.status]}</span>
        </>
      ) : project ? (
        <>
          <ProjectLogo project={project} className="size-4 rounded-[4px]" />
          <span className="truncate text-foreground">{project.name}</span>
        </>
      ) : null}
      <span className="tabular-nums">{item.count}</span>
    </>
  )
})

const SECTION_HEADER =
  "flex h-8 items-center gap-2 px-2.5 text-xs font-medium text-muted-foreground"

/**
 * The tasks in view, in sections. Up to ~150 rows they are plain elements (the
 * headers stick while their section scrolls); beyond that only the rows on
 * screen exist, and the headers scroll with the list. J/K and a click bring
 * the selected row into view without animating.
 */
export function TaskList({
  view,
  projects,
  selectedId,
  onSelect,
  onWarm,
  empty,
}: ListProps) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const mobile = useIsMobile()
  const byId = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects]
  )
  const rowCount = view.rows.length
  // One width for every code column in the list, so groups line up too.
  const codeChars = useMemo(() => {
    let longest = 0
    for (const row of view.rows) {
      const project = byId.get(row.projectId)
      if (project && row.number > 0) {
        longest = Math.max(longest, taskCode(project.key, row.number).length)
      }
    }
    return longest
  }, [view.rows, byId])
  const codeStyle: CSSProperties & Record<"--code-chars", number> = {
    "--code-chars": codeChars,
  }
  const virtual = rowCount > VIRTUALIZE_AFTER

  const renderRow = (row: Row) => {
    const project = byId.get(row.projectId)
    return (
      <TaskRow
        key={row.id}
        row={row}
        code={
          project && row.number > 0 ? taskCode(project.key, row.number) : ""
        }
        selected={row.id === selectedId}
        onSelect={onSelect}
        onWarm={onWarm}
      />
    )
  }

  const rowHeight = mobile ? ROW_HEIGHT_PHONE : ROW_HEIGHT
  // The virtualizer's functions are read at render and never memoized by us.
  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: virtual ? view.items.length : 0,
    getScrollElement: () => scroller,
    estimateSize: (index) =>
      view.items[index]?.kind === "header" ? HEADER_HEIGHT : rowHeight,
    overscan: 12,
    getItemKey: (index) => view.items[index]?.key ?? index,
  })

  useEffect(() => {
    if (!selectedId || !scroller) return
    if (virtual) {
      const index = view.items.findIndex(
        (item) => item.kind === "row" && item.row.id === selectedId
      )
      if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" })
      return
    }
    scroller
      .querySelector("[data-selected]")
      ?.scrollIntoView({ block: "nearest" })
  }, [selectedId, scroller, virtual, view.items, virtualizer])

  let body: ReactNode
  if (rowCount === 0) {
    body = empty
  } else if (virtual) {
    body = (
      <div
        className="relative mx-2"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((entry) => {
          const item = view.items[entry.index]
          if (!item) return null
          return (
            <div
              key={entry.key}
              data-index={entry.index}
              ref={virtualizer.measureElement}
              className="absolute top-0 left-0 w-full"
              style={{ transform: `translateY(${entry.start}px)` }}
            >
              {item.kind === "header" ? (
                <div className={SECTION_HEADER}>
                  <Header item={item} projects={byId} />
                </div>
              ) : (
                renderRow(item.row)
              )}
            </div>
          )
        })}
      </div>
    )
  } else {
    body = <Sections view={view} byId={byId} renderRow={renderRow} />
  }

  return (
    <div
      ref={setScroller}
      style={codeStyle}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
    >
      {body}
      <div className="h-8" aria-hidden />
    </div>
  )
}

function Sections({
  view,
  byId,
  renderRow,
}: {
  view: ListView
  byId: ReadonlyMap<string, Project>
  renderRow: (row: Row) => ReactNode
}) {
  const sections = useMemo(() => {
    const out: {
      header: Extract<ListItem, { kind: "header" }>
      rows: Row[]
    }[] = []
    for (const item of view.items) {
      if (item.kind === "header") out.push({ header: item, rows: [] })
      else out.at(-1)?.rows.push(item.row)
    }
    return out
  }, [view.items])

  return (
    <div className="flex flex-col gap-2 px-2">
      {sections.map(({ header, rows }) => (
        <section
          key={header.key}
          aria-label={
            header.group.type === "status"
              ? STATUS_LABEL[header.group.status]
              : (byId.get(header.group.projectId)?.name ?? "Projeto")
          }
        >
          <div
            className={`${SECTION_HEADER} sticky top-0 z-10 bg-background/90 backdrop-blur-sm`}
          >
            <Header item={header} projects={byId} />
          </div>
          {rows.map(renderRow)}
        </section>
      ))}
    </div>
  )
}

/** The list's empty state: filtered away, or nothing created yet. */
export function EmptyList({ filtered }: { filtered: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-16 text-center text-sm text-muted-foreground">
      <p>
        {filtered
          ? "Nada por aqui com esses filtros."
          : "Nenhuma tarefa ainda."}
      </p>
      <p className="text-xs">
        <Kbd>C</Kbd> cria uma tarefa
      </p>
    </div>
  )
}

/** The list's place while it loads: the rows are the same height as real ones. */
export function TaskListSkeleton() {
  return (
    <div className="min-h-0 flex-1 overflow-hidden px-2" aria-hidden>
      <div className="flex h-8 items-center gap-2 px-2.5">
        <Skeleton className="size-3 rounded-full" />
        <Skeleton className="h-3 w-24" />
      </div>
      {Array.from({ length: 9 }, (_, index) => (
        <div
          key={index}
          className="flex h-9 items-center gap-2.5 px-2.5 max-md:h-14"
        >
          <Skeleton className="size-3.5 rounded-full" />
          <Skeleton
            className="h-3"
            style={{ width: `${48 + ((index * 37) % 40)}%` }}
          />
        </div>
      ))}
    </div>
  )
}
