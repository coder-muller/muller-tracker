import { createRootRoute, Outlet } from "@tanstack/react-router"

import { NotFound } from "@/components/not-found"
import { AppProviders } from "@/components/providers/app-providers"
import { RouteError } from "@/components/route-error"
import { RouteProgress } from "@/components/route-progress"

export const Route = createRootRoute({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: RouteError,
})

function Root() {
  return (
    <AppProviders>
      <RouteProgress />
      <Outlet />
    </AppProviders>
  )
}
