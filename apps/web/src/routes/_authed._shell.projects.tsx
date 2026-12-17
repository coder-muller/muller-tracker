import { createFileRoute } from "@tanstack/react-router"

import { TrilhoPage } from "@/components/tasks/trilho"
import { parseTrilhoSearch } from "@/lib/tasks/search"

/**
 * The Trilho: projects, tasks, the open task and its history. This route draws
 * all of it; the routes below it (`/projects/$key`, `/projects/$key/$number`)
 * only say which project and task, so moving between tasks never remounts the
 * panels. The status chips live in `?status=`.
 */
export const Route = createFileRoute("/_authed/_shell/projects")({
  validateSearch: (search: Record<string, unknown>) =>
    parseTrilhoSearch(search),
  component: TrilhoPage,
})
