import { createFileRoute } from "@tanstack/react-router"

import { MembersPage } from "@/components/settings/members/members-page"

export const Route = createFileRoute("/_authed/_shell/settings/members")({
  component: MembersPage,
})
