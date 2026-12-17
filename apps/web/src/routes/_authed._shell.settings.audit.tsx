import { createFileRoute } from "@tanstack/react-router"

import { AuditPage } from "@/components/settings/audit/audit-page"
import { parseAuditSearch } from "@/lib/audit/search"
import { getActiveWorkspaceId } from "@/lib/auth/session"

export const Route = createFileRoute("/_authed/_shell/settings/audit")({
  // Filters live in the URL; anything invalid is dropped silently.
  validateSearch: (search: Record<string, unknown>) => parseAuditSearch(search),
  // Members without permission to read the log never see the screen.
  beforeLoad: async ({ context }) => {
    const { requireAuditAccess } = await import("@/lib/workspaces/guards")
    await requireAuditAccess(getActiveWorkspaceId(context.session))
  },
  component: AuditPage,
})
