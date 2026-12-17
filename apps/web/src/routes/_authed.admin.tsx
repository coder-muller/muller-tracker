import { createFileRoute, notFound } from "@tanstack/react-router"
import { ADMIN_ROLE } from "api/admin-shared"

import { AdminPage } from "@/components/admin/admin-page"
import { parseAdminSearch } from "@/lib/admin/search"

/**
 * The platform admin area, outside the workspace shell: it is about accounts,
 * not about any one workspace. To anyone without the admin role it is a plain
 * "not found", the same answer the API gives.
 */
export const Route = createFileRoute("/_authed/admin")({
  validateSearch: parseAdminSearch,
  beforeLoad: ({ context }) => {
    if (context.session.user.role !== ADMIN_ROLE) throw notFound()
  },
  component: AdminPage,
})
