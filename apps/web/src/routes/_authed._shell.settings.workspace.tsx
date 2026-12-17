import { createFileRoute } from "@tanstack/react-router"

import { WorkspaceSettingsPage } from "@/components/settings/workspace/workspace-settings-page"

type WorkspaceSettingsSearch = {
  /** A member id: opens the ownership transfer with that member chosen. */
  transferTo?: string
}

export const Route = createFileRoute("/_authed/_shell/settings/workspace")({
  // By hand: zod would ride in the entry chunk with the route's search parser.
  validateSearch: (search: Record<string, unknown>): WorkspaceSettingsSearch =>
    typeof search.transferTo === "string" && search.transferTo !== ""
      ? { transferTo: search.transferTo }
      : {},
  component: WorkspaceSettingsPage,
})
