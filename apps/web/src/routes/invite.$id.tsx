import { createFileRoute } from "@tanstack/react-router"

import { InvitePage } from "@/components/invite/invite-page"
import { AppProviders } from "@/components/providers/app-providers"

/** Public: the link in the invitation e-mail works signed in or out. */
export const Route = createFileRoute("/invite/$id")({
  component: InviteRoute,
})

function InviteRoute() {
  const { id } = Route.useParams()

  return (
    <AppProviders>
      <InvitePage invitationId={id} />
    </AppProviders>
  )
}
