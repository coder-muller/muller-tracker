import { createFileRoute } from "@tanstack/react-router"

import { AppShell } from "@/components/shell/app-shell"

/** The signed-in frame (sidebar, header) around every screen of a workspace. */
export const Route = createFileRoute("/_authed/_shell")({
  component: AppShell,
})
