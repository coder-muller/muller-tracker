import { createFileRoute, redirect } from "@tanstack/react-router"

import { LandingPage } from "@/components/landing/landing-page"
import { DEFAULT_AFTER_SIGN_IN } from "@/lib/auth/safe-next"

/** The home is for guests: a signed-in user goes straight to the app. */
export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    if (await context.getSession()) {
      throw redirect({ href: DEFAULT_AFTER_SIGN_IN, replace: true })
    }
  },
  component: LandingPage,
})
