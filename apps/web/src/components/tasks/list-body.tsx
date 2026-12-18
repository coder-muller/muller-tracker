import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconFilter,
  IconFolderPlus,
  IconFolderQuestion,
  IconPlus,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"

import { Kbd } from "@/components/tasks/glyphs"
import { TaskList, TaskListSkeleton } from "@/components/tasks/task-list"
import { VIEW_PANEL_ID, viewTabId } from "@/components/tasks/view-tabs"
import { EmptyState } from "@/components/workspaces/empty-state"
import type { TaskRow } from "@/lib/tasks/shared"
import type { useTrilho } from "@/lib/tasks/use-trilho"
import type { ViewKey } from "@/lib/tasks/view"

/** The open count under a project's name: everything not done yet. */
export function openCountOf(
  trilho: Pick<ReturnType<typeof useTrilho>, "statusCounts">
) {
  const { todo, doing, review, approved } = trilho.statusCounts
  return todo + doing + review + approved
}

/** What an empty tab says, and where it sends the person (Ativas has its own). */
const EMPTY_VIEW: Record<
  Exclude<ViewKey, "active" | "all">,
  { title: string; description: string }
> = {
  review: {
    title: "Nada para revisar",
    description: "Quando um agente entregar uma tarefa, ela aparece aqui.",
  },
  approved: {
    title: "Nada aprovado",
    description: "Tarefas aprovadas esperam o merge aqui.",
  },
  done: {
    title: "Nada concluído ainda",
    description: "Tarefas com o PR mergeado aparecem aqui.",
  },
}

/** A primary action with its key, the key hidden where there is no keyboard. */
function Primary({
  children,
  kbd,
  onClick,
}: {
  children: ReactNode
  kbd: string
  onClick: () => void
}) {
  return (
    <Button size="sm" onClick={onClick}>
      {children}
      <Kbd className="ml-0.5 border-transparent bg-primary-foreground/15 text-primary-foreground/80 [@media(hover:none)]:hidden">
        {kbd}
      </Kbd>
    </Button>
  )
}

/**
 * What the list pane shows below its tabs: rows, a skeleton, or why not. Every
 * "why not" is the same EmptyState, centered in the pane, with one way on.
 */
export function ListBody({
  trilho,
  selectedId,
  onSelect,
  onWarm,
  onView,
  onNewTask,
  onNewProject,
}: {
  trilho: ReturnType<typeof useTrilho>
  selectedId: string | null
  onSelect: (row: TaskRow) => void
  onWarm: (row: TaskRow) => void
  onView: (key: ViewKey) => void
  onNewTask: () => void
  /** Present when the person may create projects. */
  onNewProject?: (() => void) | undefined
}) {
  if (trilho.failed && !trilho.ready) {
    return (
      <EmptyState
        variant="plain"
        icon={IconAlertTriangle}
        title="Não foi possível carregar as tarefas"
        description="A conexão caiu no meio do caminho. Tente de novo em instantes."
        action={
          <Button variant="outline" size="sm" onClick={trilho.refetch}>
            Tentar de novo
          </Button>
        }
      />
    )
  }
  if (!trilho.ready) return <TaskListSkeleton />
  if (trilho.projects.length === 0) {
    return onNewProject ? (
      <EmptyState
        variant="plain"
        icon={IconFolderPlus}
        title="Crie seu primeiro projeto"
        description="Projetos agrupam as tarefas e dão o código delas, como CAL-14."
        action={
          <Primary kbd="P" onClick={onNewProject}>
            Novo projeto
          </Primary>
        }
      />
    ) : (
      <EmptyState
        variant="plain"
        icon={IconFolderPlus}
        title="Nenhum projeto ainda"
        description="Peça a alguém com acesso para criar o primeiro projeto."
      />
    )
  }
  if (trilho.key !== null && !trilho.project) {
    return (
      <EmptyState
        variant="plain"
        icon={IconFolderQuestion}
        title="Não encontramos este projeto"
        description="O link pode estar errado, ou o projeto foi arquivado."
        action={
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link to="/projects" />}
          >
            Ver todos os projetos
          </Button>
        }
      />
    )
  }

  let empty: ReactNode = null
  if (trilho.total === 0) {
    empty = (
      <EmptyState
        variant="plain"
        icon={IconPlus}
        title={
          trilho.project
            ? `Nenhuma tarefa em ${trilho.project.name}`
            : "Nenhuma tarefa ainda"
        }
        description="Registre a primeira para um agente pegar."
        action={
          <Primary kbd="C" onClick={onNewTask}>
            Nova tarefa
          </Primary>
        }
      />
    )
  } else if (trilho.viewKey === "active") {
    empty = (
      <EmptyState
        variant="plain"
        icon={IconCircleCheck}
        title="Tudo em dia"
        description={
          trilho.project
            ? "Não há tarefas abertas neste projeto."
            : "Não há tarefas abertas nos seus projetos."
        }
        action={
          <Button variant="outline" size="sm" onClick={() => onView("done")}>
            Ver concluídas
          </Button>
        }
      />
    )
  } else {
    const copy =
      trilho.viewKey && trilho.viewKey !== "all"
        ? EMPTY_VIEW[trilho.viewKey]
        : {
            title: "Nada por aqui",
            description: "Nenhuma tarefa tem esses status.",
          }
    empty = (
      <EmptyState
        variant="plain"
        icon={IconFilter}
        title={copy.title}
        description={copy.description}
        action={
          <Button variant="outline" size="sm" onClick={() => onView("active")}>
            Voltar para Ativas
          </Button>
        }
      />
    )
  }

  const panel = trilho.hasTabs
    ? {
        role: "tabpanel" as const,
        id: VIEW_PANEL_ID,
        "aria-labelledby": trilho.viewKey
          ? viewTabId(trilho.viewKey)
          : undefined,
        "aria-label": trilho.viewKey ? undefined : "Tarefas",
      }
    : { role: "region" as const, "aria-label": "Tarefas" }

  return (
    <div {...panel} className="flex min-h-0 flex-1 flex-col">
      <TaskList
        view={trilho.view}
        projects={trilho.projects}
        selectedId={selectedId}
        onSelect={onSelect}
        onWarm={onWarm}
        empty={empty}
      />
    </div>
  )
}
