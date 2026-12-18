import { createFileRoute } from "@tanstack/react-router"

import { InvitationsScreen } from "@/components/invitations/invitations-screen"

/** Your invitations, outside the workspace's settings (they follow you across workspaces). */
export const Route = createFileRoute("/_authed/_shell/invitations")({
  component: InvitationsScreen,
})
