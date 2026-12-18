import { createFileRoute } from "@tanstack/react-router"

import { AccountScreen } from "@/components/account/account-screen"

/** Your account, outside the workspace's settings (it follows you across workspaces). */
export const Route = createFileRoute("/_authed/_shell/account")({
  component: AccountScreen,
})
