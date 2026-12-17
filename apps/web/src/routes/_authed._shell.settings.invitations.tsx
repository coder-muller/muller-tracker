import { createFileRoute } from "@tanstack/react-router"

import { InvitationsPage } from "@/components/settings/invitations/invitations-page"

export const Route = createFileRoute("/_authed/_shell/settings/invitations")({
  component: InvitationsPage,
})
