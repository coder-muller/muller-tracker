import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconFilter,
  IconFolderPlus,
  IconFolderQuestion,
  IconPlus,
  IconSearch,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"

import { Kbd } from "@/components/tasks/glyphs"
import { TaskList, TaskListSkeleton } from "@/components/tasks/task-list"
import { EmptyState } from "@/components/workspaces/empty-state"
import { DEFAULT_STATUSES, type TaskRow } from "@/lib/tasks/shared"
import type { useTrilho, useTrilhoNav } from "@/lib/tasks/use-trilho"
import { isDefaultFilter } from "@/lib/tasks/view"

/** The open count under a project's name: everything not done yet. */
export function openCountOf(
  trilho: Pick<ReturnType<typeof useTrilho>, "statusCounts">
) {
  const { todo, doing, review, approved } = trilho.statusCounts
  return todo + doing + review + approved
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
 * What the list pane shows below its bar: rows, a skeleton, or why not. Every
 * "why not" is the same EmptyState, centered in the pane, with one way on.
 */
export function ListBody({
  trilho,
  selectedId,
  onSelect,
  onWarm,
  nav,
  onNewTask,
  onNewProject,
}: {
  trilho: ReturnType<typeof useTrilho>
  selectedId: string | null
  onSelect: (row: TaskRow) => void
  onWarm: (row: TaskRow) => void
  nav: ReturnType<typeof useTrilhoNav>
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
  } else if (trilho.view.rows.length === 0) {
    const query = trilho.listQuery.trim()
    if (query) {
      empty = (
        <EmptyState
          variant="plain"
          icon={IconSearch}
          title={
            <span className="[overflow-wrap:anywhere]">
              Nenhuma tarefa para “{query}”
            </span>
          }
          description="A busca olha o título e o código."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => trilho.setQuery("", true)}
            >
              Limpar busca
            </Button>
          }
        />
      )
    } else if (!isDefaultFilter(trilho.statuses, trilho.priorities)) {
      empty = (
        <EmptyState
          variant="plain"
          icon={IconFilter}
          title="Nada com esses filtros"
          description="Nenhuma tarefa combina com o que está marcado."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void nav.setFilters({
                  statuses: [...DEFAULT_STATUSES],
                  priorities: [],
                })
              }
            >
              Limpar filtros
            </Button>
          }
        />
      )
    } else {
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
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void nav.setFilters({ statuses: ["done"], priorities: [] })
              }
            >
              Ver concluídas
            </Button>
          }
        />
      )
    }
  }

  return (
    <section aria-label="Tarefas" className="flex min-h-0 flex-1 flex-col">
      <TaskList
        view={trilho.view}
        projects={trilho.projects}
        selectedId={selectedId}
        onSelect={onSelect}
        onWarm={onWarm}
        query={trilho.listQuery}
        empty={empty}
      />
    </section>
  )
}
