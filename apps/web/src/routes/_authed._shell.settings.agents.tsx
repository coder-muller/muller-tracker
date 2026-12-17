import { createFileRoute } from "@tanstack/react-router"

import { AgentsPage } from "@/components/settings/agents/agents-page"

export const Route = createFileRoute("/_authed/_shell/settings/agents")({
  component: AgentsPage,
})
