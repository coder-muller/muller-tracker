import { createFileRoute } from "@tanstack/react-router"

import { SettingsLayout } from "@/components/settings/settings-layout"

/** Every settings screen, the workspace's and yours, shares the aside. */
export const Route = createFileRoute("/_authed/_shell/settings")({
  component: SettingsLayout,
})
