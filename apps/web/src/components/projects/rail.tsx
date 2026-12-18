import { memo } from "react"
import { Link } from "@tanstack/react-router"
import {
  IconArchive,
  IconPencil,
  IconPlus,
  IconSettings,
  IconStack2,
} from "@tabler/icons-react"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@workspace/ui/components/context-menu"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"

import { ProjectLogo } from "@/components/projects/project-logo"
import { PANE_HEADER, ReviewDot } from "@/components/tasks/glyphs"
import type { Project } from "@/lib/tasks/shared"
import type { ProjectCount } from "@/lib/tasks/view"

const RAIL_ITEM =
  "relative flex h-9 w-full items-center gap-2.5 rounded-lg text-[13px] outline-none transition-[background-color,color] duration-150 hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring/50"

type ItemProps = {
  project: Project
  index: number
  active: boolean
  dimmed: boolean
  compact: boolean
  review: number
  canEdit: boolean
  onOpen: (key: string) => void
  onEdit: (project: Project) => void
  onArchive: (project: Project) => void
}

/** One project of the rail; right click (or long press) edits or archives it. */
const RailItem = memo(function RailItem({
  project,
  index,
  active,
  dimmed,
  compact,
  review,
  canEdit,
  onOpen,
  onEdit,
  onArchive,
}: ItemProps) {
  const button = (
    <button
      type="button"
      onClick={() => onOpen(project.key)}
      aria-current={active || undefined}
      aria-label={compact ? project.name : undefined}
      className={cn(
        RAIL_ITEM,
        "aria-[current]:bg-foreground/[0.07] aria-[current]:font-medium",
        compact ? "justify-center px-0" : "px-2",
        dimmed && "text-foreground/90"
      )}
    >
      <ProjectLogo project={project} />
      {compact ? (
        review > 0 ? (
          <span className="absolute top-1 right-2 size-2 rounded-full bg-amber-500 ring-2 ring-sidebar" />
        ) : null
      ) : (
        <>
          <span className="flex-1 truncate text-left">{project.name}</span>
          <ReviewDot count={review} />
        </>
      )}
    </button>
  )

  const withTooltip = compact ? (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="right">
        {project.name}
        {index < 9 ? ` · ⌘${index + 1}` : ""}
      </TooltipContent>
    </Tooltip>
  ) : (
    button
  )

  if (!canEdit) return withTooltip
  return (
    <ContextMenu>
      <ContextMenuTrigger>{withTooltip}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onClick={() => onEdit(project)}>
          <IconPencil />
          Editar nome e marca
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          onClick={() => onArchive(project)}
        >
          <IconArchive />
          Arquivar projeto
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
})

type RailProps = {
  projects: readonly Project[] | undefined
  counts: ReadonlyMap<string, ProjectCount>
  activeKey: string | null
  allOn: boolean
  compact: boolean
  canCreate: boolean
  canEdit: boolean
  onOpen: (key: string) => void
  onToggleAll: () => void
  onCreate: () => void
  onEdit: (project: Project) => void
  onArchive: (project: Project) => void
}

/**
 * The projects, as a rail: names and counts, or only logos (56px) when it is
 * dragged narrow or folded with `[`. The stack button (⌘0) shows every project
 * at once: a view, not a project.
 */
export function Rail({
  projects,
  counts,
  activeKey,
  allOn,
  compact,
  canCreate,
  canEdit,
  onOpen,
  onToggleAll,
  onCreate,
  onEdit,
  onArchive,
}: RailProps) {
  const allButton = (
    <button
      type="button"
      aria-pressed={allOn}
      aria-label="Todos os projetos"
      onClick={onToggleAll}
      className={cn(
        "grid size-7 place-items-center rounded-md text-muted-foreground transition-[background-color,color] duration-150 outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
        allOn &&
          "bg-foreground text-background hover:bg-foreground hover:text-background"
      )}
    >
      <IconStack2 className="size-4" />
    </button>
  )

  const footerItems = canCreate
    ? [
        {
          key: "new",
          label: "Novo projeto",
          icon: IconPlus,
          onClick: onCreate,
        },
      ]
    : []

  return (
    <nav aria-label="Projetos" className="flex h-full flex-col">
      <div
        className={cn(
          PANE_HEADER,
          compact ? "justify-center" : "justify-between pr-3 pl-4"
        )}
      >
        {compact ? null : (
          <span className="text-xs font-medium text-muted-foreground">
            Projetos
          </span>
        )}
        <Tooltip>
          <TooltipTrigger render={allButton} />
          <TooltipContent side={compact ? "right" : "bottom"}>
            {allOn ? "Voltar ao projeto" : "Ver todos os projetos"} · ⌘0
          </TooltipContent>
        </Tooltip>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2">
        {projects?.length === 0 && !compact ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            Nenhum projeto ainda
          </p>
        ) : null}
        {projects
          ? projects.map((project, index) => (
              <RailItem
                key={project.id}
                project={project}
                index={index}
                active={!allOn && project.key === activeKey}
                dimmed={allOn}
                compact={compact}
                review={counts.get(project.id)?.review ?? 0}
                canEdit={canEdit}
                onOpen={onOpen}
                onEdit={onEdit}
                onArchive={onArchive}
              />
            ))
          : [0, 1, 2].map((index) => (
              <div
                key={index}
                className={cn(
                  "flex h-9 items-center gap-2.5",
                  compact ? "justify-center" : "px-2"
                )}
              >
                <Skeleton className="size-5 rounded-md" />
                {compact ? null : <Skeleton className="h-3 w-24" />}
              </div>
            ))}
      </div>

      <div className="mt-auto flex flex-col gap-0.5 border-t px-2 py-2">
        {footerItems.map(({ key, label, icon: Icon, onClick }) => (
          <button
            key={key}
            type="button"
            aria-label={compact ? label : undefined}
            title={compact ? label : undefined}
            onClick={onClick}
            className={cn(
              RAIL_ITEM,
              "text-muted-foreground hover:text-foreground",
              compact ? "justify-center px-0" : "px-2"
            )}
          >
            <Icon className="size-4" />
            {compact ? null : label}
          </button>
        ))}
        <Link
          to="/settings/projects"
          aria-label={compact ? "Configurações" : undefined}
          title={compact ? "Configurações" : undefined}
          className={cn(
            RAIL_ITEM,
            "text-muted-foreground hover:text-foreground",
            compact ? "justify-center px-0" : "px-2"
          )}
        >
          <IconSettings className="size-4" />
          {compact ? null : "Configurações"}
        </Link>
      </div>
    </nav>
  )
}
