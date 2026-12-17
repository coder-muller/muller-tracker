import { createFileRoute, redirect } from "@tanstack/react-router"

/** /settings alone opens the first section. */
export const Route = createFileRoute("/_authed/_shell/settings/")({
  beforeLoad: () => {
    throw redirect({ to: "/settings/workspace", replace: true })
  },
})
