import { createFileRoute } from "@tanstack/react-router"

import { InboxPage } from "@/components/inbox/inbox-page"

/** The signed-in home: sign-in, onboarding and invitations all land here. */
export const Route = createFileRoute("/_authed/_shell/inbox")({
  component: InboxPage,
})
