import { createFileRoute, redirect } from "@tanstack/react-router"

import { DEFAULT_AFTER_SIGN_IN } from "@/lib/auth/safe-next"

/**
 * There is no landing page yet: `/` sends a signed-in user to the app and
 * everyone else to sign-in.
 */
export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    if (await context.getSession()) {
      throw redirect({ href: DEFAULT_AFTER_SIGN_IN, replace: true })
    }
    throw redirect({ to: "/sign-in", replace: true })
  },
})
