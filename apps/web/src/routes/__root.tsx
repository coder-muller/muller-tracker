import { createRootRouteWithContext, Outlet } from "@tanstack/react-router"

import { NotFound } from "@/components/not-found"
import { RouteError } from "@/components/route-error"
import { RouteProgress } from "@/components/route-progress"
import type { getSession } from "@/lib/auth/session"

export const Route = createRootRouteWithContext<{
  /** One shared, cached session lookup, for guards and links alike. */
  getSession: typeof getSession
}>()({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: RouteError,
})

function Root() {
  return (
    <>
      <RouteProgress />
      <Outlet />
    </>
  )
}
