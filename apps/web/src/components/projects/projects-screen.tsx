import {
  IconChevronRight,
  IconFolderPlus,
  IconPlus,
  IconStack2,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@workspace/ui/components/context-menu"
import { cn } from "@workspace/ui/lib/utils"

import { ProjectLogo } from "@/components/projects/project-logo"
import { PANE_HEADER, ReviewDot } from "@/components/tasks/glyphs"
import { EmptyState } from "@/components/workspaces/empty-state"
import type { Project } from "@/lib/tasks/shared"
import type { ProjectCount } from "@/lib/tasks/view"

/** Phone, first level of the stack: pick a project (or all of them). */
export function ProjectsScreen({
  projects,
  counts,
  canCreate,
  canEdit,
  onOpen,
  onAll,
  onCreate,
  onEdit,
  onArchive,
}: {
  projects: readonly Project[] | undefined
  counts: ReadonlyMap<string, ProjectCount>
  canCreate: boolean
  canEdit: boolean
  onOpen: (key: string) => void
  onAll: () => void
  onCreate: () => void
  onEdit: (project: Project) => void
  onArchive: (project: Project) => void
}) {
  return (
    <div className="flex h-full flex-col">
      <div className={cn(PANE_HEADER, "justify-between px-4")}>
        <span className="text-[15px] font-medium">Projetos</span>
        <button
          type="button"
          onClick={onAll}
          className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground active:bg-muted"
        >
          <IconStack2 className="size-4" />
          Ver todos
          <ReviewDot count={counts.get("all")?.review ?? 0} />
        </button>
      </div>
      <ul
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2",
          projects?.length === 0 && "hidden"
        )}
      >
        {projects
          ? projects.map((project) => {
              const button = (
                <button
                  type="button"
                  onClick={() => onOpen(project.key)}
                  className="flex h-16 w-full items-center gap-3 rounded-xl px-3 text-left active:bg-muted"
                >
                  <ProjectLogo project={project} size="lg" className="size-9" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[15px] font-medium">
                      {project.name}
                    </span>
                    <span className="text-[13px] text-muted-foreground">
                      {counts.get(project.id)?.open ?? 0} abertos
                    </span>
                  </span>
                  <ReviewDot count={counts.get(project.id)?.review ?? 0} />
                  <IconChevronRight className="size-4 text-muted-foreground/60" />
                </button>
              )
              return (
                <li key={project.id}>
                  {canEdit ? (
                    <ContextMenu>
                      <ContextMenuTrigger>{button}</ContextMenuTrigger>
                      <ContextMenuContent>
                        <ContextMenuItem onClick={() => onEdit(project)}>
                          Editar nome e marca
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                          variant="destructive"
                          onClick={() => onArchive(project)}
                        >
                          Arquivar projeto
                        </ContextMenuItem>
                      </ContextMenuContent>
                    </ContextMenu>
                  ) : (
                    button
                  )}
                </li>
              )
            })
          : [0, 1, 2].map((index) => (
              <li key={index} className="flex h-16 items-center gap-3 px-3">
                <Skeleton className="size-9 rounded-[9px]" />
                <Skeleton className="h-4 w-32" />
              </li>
            ))}
      </ul>
      {projects?.length === 0 ? (
        <EmptyState
          variant="plain"
          icon={IconFolderPlus}
          title={
            canCreate ? "Crie seu primeiro projeto" : "Nenhum projeto ainda"
          }
          description={
            canCreate
              ? "Projetos agrupam as tarefas e dão o código delas, como CAL-14."
              : "Peça a alguém com acesso para criar o primeiro projeto."
          }
          action={
            canCreate ? (
              <Button size="sm" onClick={onCreate}>
                Novo projeto
              </Button>
            ) : undefined
          }
        />
      ) : null}
      {canCreate && projects?.length !== 0 ? (
        <div className="shrink-0 border-t bg-background px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
          <button
            type="button"
            onClick={onCreate}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border text-sm font-medium active:bg-muted"
          >
            <IconPlus className="size-4" />
            Novo projeto
          </button>
        </div>
      ) : null}
    </div>
  )
}
