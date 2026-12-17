import { createFileRoute } from "@tanstack/react-router"

import { ProjectsSettingsPage } from "@/components/settings/projects/projects-settings-page"

export const Route = createFileRoute("/_authed/_shell/settings/projects")({
  component: ProjectsSettingsPage,
})
