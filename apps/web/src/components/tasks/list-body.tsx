import { Link } from "@tanstack/react-router"

import { Button } from "@workspace/ui/components/button"

import {
  EmptyList,
  TaskList,
  TaskListSkeleton,
} from "@/components/tasks/task-list"
import type { TaskRow } from "@/lib/tasks/shared"
import type { useTrilho } from "@/lib/tasks/use-trilho"

/** The open count under a project's name: everything not done yet. */
export function openCountOf(
  trilho: Pick<ReturnType<typeof useTrilho>, "statusCounts">
) {
  const { todo, doing, review, approved } = trilho.statusCounts
  return todo + doing + review + approved
}

/** What the list pane shows below its chips: rows, a skeleton, or why not. */
export function ListBody({
  trilho,
  selectedId,
  onSelect,
  onWarm,
  onNewProject,
}: {
  trilho: ReturnType<typeof useTrilho>
  selectedId: string | null
  onSelect: (row: TaskRow) => void
  onWarm: (row: TaskRow) => void
  /** Present when the person may create projects. */
  onNewProject?: (() => void) | undefined
}) {
  if (trilho.failed && !trilho.ready) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center text-sm text-muted-foreground">
        <p>Não foi possível carregar as tarefas.</p>
        <Button variant="outline" size="sm" onClick={trilho.refetch}>
          Tentar de novo
        </Button>
      </div>
    )
  }
  if (!trilho.ready) return <TaskListSkeleton />
  if (trilho.projects.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center text-sm text-muted-foreground">
        <p>
          {onNewProject
            ? "Crie o primeiro projeto para começar a registrar tarefas."
            : "Nenhum projeto ainda. Peça a alguém com acesso para criar o primeiro."}
        </p>
        {onNewProject ? (
          <Button size="sm" onClick={onNewProject}>
            Novo projeto
          </Button>
        ) : null}
      </div>
    )
  }
  if (trilho.key !== null && !trilho.project) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center text-sm text-muted-foreground">
        <p>Não encontramos este projeto.</p>
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<Link to="/projects" />}
        >
          Ver todos os projetos
        </Button>
      </div>
    )
  }
  const total = Object.values(trilho.statusCounts).reduce((a, b) => a + b, 0)
  return (
    <TaskList
      view={trilho.view}
      projects={trilho.projects}
      selectedId={selectedId}
      onSelect={onSelect}
      onWarm={onWarm}
      empty={<EmptyList filtered={total > 0} />}
    />
  )
}
