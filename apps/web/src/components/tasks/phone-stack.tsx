import type { ReactNode } from "react"
import { IconChevronRight, IconPlus, IconStack2 } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { ProjectLogo } from "@/components/projects/project-logo"
import { ProjectsScreen } from "@/components/projects/projects-screen"
import { PANE_HEADER } from "@/components/tasks/glyphs"
import { HistoryPanel } from "@/components/tasks/history-panel"
import { ListBody, openCountOf } from "@/components/tasks/list-body"
import { ViewTabs } from "@/components/tasks/view-tabs"
import { NoTaskSelected, TaskDetail } from "@/components/tasks/task-detail"
import type { Project, TaskRow } from "@/lib/tasks/shared"
import type { Trilho, useTrilhoNav } from "@/lib/tasks/use-trilho"

/**
 * One level of the phone stack: deeper screens come in from the right with the
 * drawer's curve, and the one left behind slides back a little and fades.
 * Reduced motion swaps them with no travel. The level is read from the URL, so
 * a link opens straight at the right one (and nothing animates on arrival).
 */
function Screen({
  depth,
  level,
  children,
}: {
  depth: number
  level: number
  children: ReactNode
}) {
  const active = depth === level
  const offset =
    depth < level
      ? "-translate-x-1/4 opacity-0"
      : depth > level
        ? "translate-x-full"
        : "translate-x-0"
  return (
    <div
      aria-hidden={!active}
      inert={!active}
      className={cn(
        "absolute inset-0 bg-background transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
        offset
      )}
    >
      {children}
    </div>
  )
}

type Props = {
  level: 0 | 1 | 2 | 3
  trilho: Trilho
  nav: ReturnType<typeof useTrilhoNav>
  canCreate: boolean
  canEdit: boolean
  statusOpen: boolean
  onStatusOpenChange: (open: boolean) => void
  onSelect: (row: TaskRow) => void
  onWarm: (row: TaskRow) => void
  onNewTask: () => void
  onNewProject: () => void
  onEditProject: (project: Project) => void
  onArchiveProject: (project: Project) => void
  onHistory: (open: boolean) => void
}

/** Phone: Projetos → Tarefas → Tarefa → Histórico, walked down and back up. */
export function PhoneStack({
  level,
  trilho,
  nav,
  canCreate,
  canEdit,
  statusOpen,
  onStatusOpenChange,
  onSelect,
  onWarm,
  onNewTask,
  onNewProject,
  onEditProject,
  onArchiveProject,
  onHistory,
}: Props) {
  const { project, selected, isAll, projects, counts } = trilho
  const title = isAll ? "Todos os projetos" : (project?.name ?? "")

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <Screen depth={0} level={level}>
        <ProjectsScreen
          projects={trilho.ready ? projects : undefined}
          counts={counts}
          canCreate={canCreate}
          canEdit={canEdit}
          onOpen={(key) => void nav.openProject(key)}
          onAll={() => void nav.openAll(true)}
          onCreate={onNewProject}
          onEdit={onEditProject}
          onArchive={onArchiveProject}
        />
      </Screen>

      <Screen depth={1} level={level}>
        <div className="flex h-full flex-col">
          <div className={cn(PANE_HEADER, "gap-2 px-2")}>
            <button
              type="button"
              onClick={() => void nav.openAll()}
              className="flex h-10 min-w-0 items-center gap-1.5 rounded-lg pr-2 pl-1 active:bg-muted"
            >
              <IconChevronRight className="size-4 shrink-0 rotate-180 text-muted-foreground" />
              {isAll ? (
                <IconStack2 className="size-5 shrink-0 text-muted-foreground" />
              ) : project ? (
                <ProjectLogo project={project} />
              ) : null}
              <span className="truncate text-[15px] font-medium">{title}</span>
            </button>
            {trilho.ready && trilho.total > 0 ? (
              <span className="ml-auto pr-2 text-xs text-muted-foreground tabular-nums">
                {openCountOf(trilho)} abertos
              </span>
            ) : null}
          </div>
          {trilho.hasTabs ? (
            <ViewTabs
              value={trilho.viewKey}
              counts={trilho.viewCounts}
              onChange={(next) => void nav.setView(next)}
            />
          ) : null}
          <ListBody
            trilho={trilho}
            selectedId={null}
            onSelect={onSelect}
            onWarm={onWarm}
            onView={(next) => void nav.setView(next)}
            onNewTask={onNewTask}
            onNewProject={canCreate ? onNewProject : undefined}
          />
          <div className="shrink-0 border-t bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
            <Button className="h-11 w-full" onClick={onNewTask}>
              <IconPlus className="size-4" />
              Nova tarefa
            </Button>
          </div>
        </div>
      </Screen>

      <Screen depth={2} level={level}>
        {selected ? (
          <TaskDetail
            row={selected}
            project={project ?? undefined}
            statusOpen={statusOpen}
            onStatusOpenChange={onStatusOpenChange}
            historyOpen={false}
            onToggleHistory={() => onHistory(true)}
            onBack={() => void nav.closeTask(trilho.key)}
            backLabel={title}
          />
        ) : (
          <NoTaskSelected
            missing={trilho.ready && trilho.number !== null}
            quiet={trilho.view.rows.length === 0}
            onBack={() => void nav.closeTask(trilho.key)}
          />
        )}
      </Screen>

      <Screen depth={3} level={level}>
        {selected && level === 3 ? (
          <HistoryPanel
            key={selected.id}
            taskId={selected.id}
            onClose={() => onHistory(false)}
            onBack={() => onHistory(false)}
          />
        ) : null}
      </Screen>
    </div>
  )
}
