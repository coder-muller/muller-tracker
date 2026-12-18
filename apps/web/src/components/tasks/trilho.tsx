import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { IconStack2 } from "@tabler/icons-react"
import {
  useDefaultLayout,
  type PanelImperativeHandle,
} from "react-resizable-panels"

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workspace/ui/components/resizable"
import { useIsMobile } from "@workspace/ui/hooks/use-mobile"
import { cn } from "@workspace/ui/lib/utils"

import { ArchiveProjectDialog } from "@/components/projects/archive-project-dialog"
import { ProjectLogo } from "@/components/projects/project-logo"
import {
  LazyProjectDialog,
  preloadProjectDialog,
} from "@/components/projects/lazy-project-dialog"
import { Rail } from "@/components/projects/rail"
import { HistoryPanel } from "@/components/tasks/history-panel"
import { LazyComposer, preloadComposer } from "@/components/tasks/lazy-composer"
import { preloadMarkdown } from "@/components/tasks/markdown"
import { PANE_HEADER } from "@/components/tasks/glyphs"
import { ShortcutsDialog } from "@/components/tasks/shortcuts-dialog"
import { NoTaskSelected, TaskDetail } from "@/components/tasks/task-detail"
import {
  TrilhoFilterBar,
  type FilterBarHandle,
} from "@/components/tasks/filter-bar"
import { ListBody, openCountOf } from "@/components/tasks/list-body"
import { PhoneStack } from "@/components/tasks/phone-stack"
import { whenIdle } from "@/lib/idle"
import { openComposer } from "@/lib/tasks/composer"
import {
  setHistoryOpen,
  setLastProjectKey,
  useHistoryOpen,
} from "@/lib/tasks/local"
import { prefetchTask } from "@/lib/tasks/queries"
import type { Project, TaskRow } from "@/lib/tasks/shared"
import { useTrilhoShortcuts } from "@/lib/tasks/use-shortcuts"
import { useTrilho, useTrilhoNav } from "@/lib/tasks/use-trilho"
import { useCan } from "@/lib/workspaces/queries"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"
import { toast } from "@/lib/toast"

/**
 * "Trilho": a rail of projects, the tasks of the chosen one, and the task
 * itself, with its history as a fourth column. Every pane header is 48px, so
 * one hairline runs across all of them. Everything the person is looking at
 * lives in the URL (`/projects/CAL/14?status=…`), so Back, reload and a
 * shared link land on the same screen.
 */
export function TrilhoPage() {
  const mobile = useIsMobile()
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const trilho = useTrilho()
  const nav = useTrilhoNav(trilho)
  const canCreate = useCan("project", "create")
  const canEdit = useCan("project", "update")
  const historyOpen = useHistoryOpen()
  const [statusOpen, setStatusOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const [dialog, setDialog] = useState<{
    open: boolean
    project: Project | undefined
    nonce: number
  }>({ open: false, project: undefined, nonce: 0 })
  const [archiving, setArchiving] = useState<Project | null>(null)
  const railRef = useRef<PanelImperativeHandle | null>(null)
  const barRef = useRef<FilterBarHandle | null>(null)
  const { project, selected, projects, view, key } = trilho

  // `/inbox` goes back to the project the person was last in.
  useEffect(() => {
    if (project) setLastProjectKey(workspaceId, project.key)
  }, [workspaceId, project])

  // The code the first task opens needs is warm before it is asked for.
  useEffect(
    () =>
      whenIdle(() => {
        preloadMarkdown()
        preloadComposer()
        preloadProjectDialog()
      }, 2000),
    []
  )

  const openDialog = useCallback((target?: Project) => {
    preloadProjectDialog()
    setDialog((current) => ({
      open: true,
      project: target,
      nonce: current.nonce + 1,
    }))
  }, [])
  const closeDialog = useCallback(
    (open: boolean) => setDialog((current) => ({ ...current, open })),
    []
  )

  const select = useCallback(
    (row: TaskRow) => {
      const owner = projects.find((item) => item.id === row.projectId)
      if (owner) void nav.openTask(owner, row)
    },
    [projects, nav]
  )
  const warm = useCallback(
    (row: TaskRow) => prefetchTask(queryClient, workspaceId, row.id),
    [queryClient, workspaceId]
  )

  const newTask = useCallback(() => {
    if (projects.length === 0) {
      if (canCreate) openDialog()
      else toast("Peça a alguém com acesso para criar o primeiro projeto.")
      return
    }
    preloadComposer()
    openComposer(project?.id ?? null)
  }, [projects.length, canCreate, openDialog, project?.id])

  const [phoneHistory, setPhoneHistory] = useState<string | null>(null)
  const phoneLevel: 0 | 1 | 2 | 3 =
    key === null && !trilho.allFlag
      ? 0
      : trilho.number === null
        ? 1
        : phoneHistory !== null && phoneHistory === selected?.id
          ? 3
          : 2

  useTrilhoShortcuts({
    hasTask: selected !== null,
    onNew: newTask,
    onNewProject: () => {
      if (canCreate) openDialog()
    },
    // On a phone the list is one screen of a stack: its bar is out of reach
    // while a task is open.
    onSearch: () => {
      if (!mobile || phoneLevel === 1) barRef.current?.focusSearch()
    },
    onFilters: () => {
      if (!mobile || phoneLevel === 1) barRef.current?.openFilters()
    },
    onMove: (delta) => {
      const rowsInView = view.rows
      const at = rowsInView.findIndex((row) => row.id === selected?.id)
      const next =
        rowsInView[Math.min(rowsInView.length - 1, Math.max(0, at + delta))]
      if (!next) return
      const owner = projects.find((item) => item.id === next.projectId)
      if (!owner) return
      prefetchTask(queryClient, workspaceId, next.id)
      void nav.openTask(owner, next, true)
    },
    onStatus: () => setStatusOpen(true),
    onHistory: () => {
      if (mobile)
        setPhoneHistory((open) => (open ? null : (selected?.id ?? null)))
      else setHistoryOpen((open) => !open)
    },
    onToggleRail: () => {
      const rail = railRef.current
      if (!rail) return
      if (rail.isCollapsed()) rail.expand()
      else rail.collapse()
    },
    onHelp: () => setHelp(true),
    onEscape: () => {
      if (mobile) {
        if (phoneLevel === 3) setPhoneHistory(null)
        else if (phoneLevel === 2) void nav.closeTask(key)
        else if (phoneLevel === 1) void nav.openAll()
        return
      }
      if (historyOpen) setHistoryOpen(false)
      else if (selected) void nav.closeTask(key)
    },
    onAll: () => void nav.openAll(mobile),
    onProject: (index) => {
      const target = projects[index]
      if (target) void nav.openProject(target.key)
    },
  })

  const toggleAll = () => {
    if (trilho.isAll) {
      const last = project ?? projects[0]
      if (last) void nav.openProject(last.key)
    } else {
      void nav.openAll(mobile)
    }
  }

  const archivedProject = (archived: Project) => {
    if (archived.id === project?.id) void nav.openAll(mobile)
  }

  const body = (
    <>
      <LazyComposer />
      <LazyProjectDialog
        key={dialog.nonce}
        open={dialog.open}
        onOpenChange={closeDialog}
        project={dialog.project}
      />
      <ArchiveProjectDialog
        project={archiving}
        onOpenChange={(open) => (open ? null : setArchiving(null))}
        onArchived={archivedProject}
      />
      <ShortcutsDialog open={help} onOpenChange={setHelp} />
    </>
  )

  if (mobile) {
    return (
      <>
        <PhoneStack
          level={phoneLevel}
          trilho={trilho}
          nav={nav}
          barRef={barRef}
          canCreate={canCreate}
          canEdit={canEdit}
          statusOpen={statusOpen}
          onStatusOpenChange={setStatusOpen}
          onSelect={select}
          onWarm={warm}
          onNewTask={newTask}
          onNewProject={() => openDialog()}
          onEditProject={openDialog}
          onArchiveProject={setArchiving}
          onHistory={(open) =>
            setPhoneHistory(open ? (selected?.id ?? null) : null)
          }
        />
        {body}
      </>
    )
  }

  return (
    <>
      <DesktopLayout
        trilho={trilho}
        nav={nav}
        railRef={railRef}
        barRef={barRef}
        historyOpen={historyOpen}
        statusOpen={statusOpen}
        onStatusOpenChange={setStatusOpen}
        canCreate={canCreate}
        canEdit={canEdit}
        onOpenProject={(next) => void nav.openProject(next)}
        onToggleAll={toggleAll}
        onSelect={select}
        onWarm={warm}
        onNewTask={newTask}
        onNewProject={() => openDialog()}
        onEditProject={openDialog}
        onArchiveProject={setArchiving}
      />
      {body}
    </>
  )
}

/** One function for good, so a task that stays open is not drawn again per key typed. */
function toggleHistory() {
  setHistoryOpen((open) => !open)
}

type DesktopProps = {
  trilho: ReturnType<typeof useTrilho>
  nav: ReturnType<typeof useTrilhoNav>
  railRef: RefObject<PanelImperativeHandle | null>
  barRef: RefObject<FilterBarHandle | null>
  historyOpen: boolean
  statusOpen: boolean
  onStatusOpenChange: (open: boolean) => void
  canCreate: boolean
  canEdit: boolean
  onOpenProject: (key: string) => void
  onToggleAll: () => void
  onSelect: (row: TaskRow) => void
  onWarm: (row: TaskRow) => void
  onNewTask: () => void
  onNewProject: () => void
  onEditProject: (project: Project) => void
  onArchiveProject: (project: Project) => void
}

function DesktopLayout({
  trilho,
  nav,
  railRef,
  barRef,
  historyOpen,
  statusOpen,
  onStatusOpenChange,
  canCreate,
  canEdit,
  onOpenProject,
  onToggleAll,
  onSelect,
  onWarm,
  onNewTask,
  onNewProject,
  onEditProject,
  onArchiveProject,
}: DesktopProps) {
  const layout = useDefaultLayout({ id: "trilho-v1", storage: localStorage })
  const historyRef = useRef<PanelImperativeHandle | null>(null)
  const [railCompact, setRailCompact] = useState(false)
  const { project, selected, projects, counts, isAll } = trilho

  // The history column follows the toggle (button or H); dragging it shut
  // turns the toggle off again through onResize below.
  useEffect(() => {
    const panel = historyRef.current
    if (!panel) return
    if (historyOpen && panel.isCollapsed()) {
      panel.expand()
      // The first open has no width to restore: give it room to read.
      if (panel.getSize().inPixels < 340) panel.resize(360)
    }
    if (!historyOpen && !panel.isCollapsed()) panel.collapse()
  }, [historyOpen])

  const title =
    trilho.ready && projects.length === 0
      ? "Tarefas"
      : isAll
        ? "Todos os projetos"
        : (project?.name ?? "")
  const openCount = openCountOf(trilho)

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="min-h-0 flex-1"
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
    >
      <ResizablePanel
        id="rail"
        panelRef={railRef}
        defaultSize={232}
        minSize={180}
        maxSize={300}
        collapsible
        collapsedSize={56}
        onResize={(size) => setRailCompact(size.inPixels < 120)}
        className="bg-sidebar"
      >
        <Rail
          projects={trilho.ready ? projects : undefined}
          counts={counts}
          activeKey={project?.key ?? null}
          allOn={isAll}
          compact={railCompact}
          canCreate={canCreate}
          canEdit={canEdit}
          onOpen={onOpenProject}
          onToggleAll={onToggleAll}
          onCreate={onNewProject}
          onEdit={onEditProject}
          onArchive={onArchiveProject}
        />
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="list" defaultSize={400} minSize={300} maxSize={620}>
        <div className="flex h-full min-h-0 flex-col">
          <div className={cn(PANE_HEADER, "gap-2 px-4")}>
            {isAll ? (
              <IconStack2 className="size-4 text-muted-foreground" />
            ) : project ? (
              <ProjectLogo project={project} className="size-4 rounded-[4px]" />
            ) : null}
            <span className="truncate text-[13px] font-medium">{title}</span>
            {trilho.ready && trilho.total > 0 ? (
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {openCount} abertos
              </span>
            ) : null}
          </div>
          {trilho.hasBar ? (
            <TrilhoFilterBar ref={barRef} trilho={trilho} nav={nav} />
          ) : null}
          <ListBody
            trilho={trilho}
            nav={nav}
            selectedId={selected?.id ?? null}
            onSelect={onSelect}
            onWarm={onWarm}
            onNewTask={onNewTask}
            onNewProject={canCreate ? onNewProject : undefined}
          />
        </div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel id="detail" minSize={420}>
        {selected ? (
          <TaskDetail
            row={selected}
            project={project ?? undefined}
            statusOpen={statusOpen}
            onStatusOpenChange={onStatusOpenChange}
            historyOpen={historyOpen}
            onToggleHistory={toggleHistory}
          />
        ) : (
          <NoTaskSelected
            missing={trilho.ready && trilho.number !== null}
            quiet={trilho.view.rows.length === 0}
            onBack={() => void nav.closeTask(trilho.key)}
          />
        )}
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel
        id="history"
        panelRef={historyRef}
        defaultSize={0}
        minSize={300}
        maxSize={520}
        collapsible
        collapsedSize={0}
        onResize={(size) => setHistoryOpen(size.inPixels > 0)}
      >
        {historyOpen && selected && !selected.id.startsWith("tmp-") ? (
          <HistoryPanel
            key={selected.id}
            taskId={selected.id}
            onClose={() => setHistoryOpen(false)}
          />
        ) : null}
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
