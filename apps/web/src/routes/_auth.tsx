import { createFileRoute, redirect } from "@tanstack/react-router"

import { AuthLayout } from "@/components/auth/auth-layout"
import { validateAuthSearch } from "@/lib/auth/search"
import { DEFAULT_AFTER_SIGN_IN } from "@/lib/auth/safe-next"

/**
 * The guest pages. A signed-in user is sent on to `next`, except on
 * /reset-password, which stays reachable (someone may reset a password they
 * forgot while another tab is signed in).
 */
export const Route = createFileRoute("/_auth")({
  validateSearch: validateAuthSearch,
  beforeLoad: async ({ context, location, search }) => {
    if (location.pathname === "/reset-password") return

    if (await context.getSession()) {
      throw redirect({
        href: search.next ?? DEFAULT_AFTER_SIGN_IN,
        replace: true,
      })
    }
  },
  component: AuthLayout,
})
