import { createFileRoute } from "@tanstack/react-router"

import { OnboardingPage } from "@/components/onboarding/onboarding-page"

export type OnboardingSearch = { step?: "invite" }

/**
 * First workspace: outside the shell. `?step=invite` is the step after creating.
 */
export const Route = createFileRoute("/_authed/onboarding")({
  validateSearch: (search: Record<string, unknown>): OnboardingSearch =>
    search.step === "invite" ? { step: "invite" } : {},
  component: OnboardingPage,
})
