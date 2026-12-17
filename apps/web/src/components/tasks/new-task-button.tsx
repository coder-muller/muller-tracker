import { useLocation, useParams } from "@tanstack/react-router"
import { IconPlus } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"

import { preloadComposer } from "@/components/tasks/lazy-composer"
import { openComposer } from "@/lib/tasks/composer"
import { useProjects } from "@/lib/tasks/queries"

/**
 * "Nova tarefa" in the header, on the Trilho only (a phone has its own button
 * at the foot of the list). The project on screen is the one it starts in.
 */
export function NewTaskButton() {
  const inTrilho = useLocation({
    select: (location) => location.pathname.startsWith("/projects"),
  })
  const key = useParams({ strict: false }).key
  const projects = useProjects().data
  if (!inTrilho || !projects || projects.length === 0) return null

  const current = projects.find(
    (project) =>
      project.key === (typeof key === "string" ? key.toUpperCase() : "")
  )
  return (
    <Button
      size="sm"
      className="gap-1.5 max-md:hidden"
      onPointerEnter={preloadComposer}
      onFocus={preloadComposer}
      onClick={() => {
        preloadComposer()
        openComposer(current?.id ?? null)
      }}
    >
      <IconPlus className="size-4" />
      Nova tarefa
    </Button>
  )
}
