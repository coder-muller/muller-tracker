import { useEffect, useState, type ComponentType } from "react"
import { useRouterState } from "@tanstack/react-router"
import { LazyMotion } from "motion/react"

import { LogoMark } from "@/components/logo"
import { cn } from "@workspace/ui/lib/utils"

import {
  AuthEnteringContext,
  AuthMarkContext,
  type AuthMarkKind,
} from "@/components/auth/auth-frame"
import { ENTRANCE_DONE_MS, ENTRANCE_MARK } from "@/components/auth/auth-motion"
import { AuthShell } from "@/components/auth/auth-shell"
import { ForgotPasswordFlow } from "@/components/auth/forgot-password-flow"
import { MailMark } from "@/components/auth/mail-mark"
import { ResetPasswordFlow } from "@/components/auth/reset-password-flow"
import { SignInFlow } from "@/components/auth/sign-in-flow"
import { SignUpFlow } from "@/components/auth/sign-up-flow"
import {
  AnimatedHeight,
  StepTransition,
} from "@/components/auth/step-transition"

// The entrance is CSS (auth-motion), so Motion only drives step changes and
// its features can arrive after first paint instead of blocking sign-in.
const loadAnimationFeatures = () =>
  import("@/lib/motion-features").then((module) => module.default)

/** One flow per auth route. The routes themselves only guard and validate. */
const FLOWS: Partial<Record<string, ComponentType>> = {
  "/_auth/sign-in": SignInFlow,
  "/_auth/sign-up": SignUpFlow,
  "/_auth/forgot-password": ForgotPasswordFlow,
  "/_auth/reset-password": ResetPasswordFlow,
}

/**
 * True for the first moments after the layout mounts, while the page
 * entrance plays. It is the layout's, so it happens once per visit: moving
 * between auth routes (or steps) never replays it.
 */
function useEntering(routeId: string | undefined) {
  const [entering, setEntering] = useState(true)
  const [firstRouteId] = useState(routeId)

  // Adjusted during render, so the swap's first frame already has no entrance.
  if (entering && routeId !== firstRouteId) {
    setEntering(false)
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setEntering(false), ENTRANCE_DONE_MS)
    return () => window.clearTimeout(timer)
  }, [])

  return entering
}

/** The mark stays still; the mail illustration crossfades in over it. */
function MarkSlot({
  kind,
  entering,
}: {
  kind: AuthMarkKind
  entering: boolean
}) {
  return (
    <div className="relative h-14">
      <StepTransition stepKey={kind} distance={0}>
        <div className="flex h-14 items-center justify-center">
          {kind === "mail" ? (
            <MailMark className={cn(entering && ENTRANCE_MARK)} />
          ) : (
            <LogoMark
              className={cn(
                "size-9 text-foreground",
                entering && ENTRANCE_MARK
              )}
            />
          )}
        </div>
      </StepTransition>
    </div>
  )
}

/**
 * The layout of every auth route: the shell, the mark, and the stage that
 * swaps the flows. It owns the entrance and the height of the stage, so a
 * move between routes is a crossfade inside one still frame, and a step
 * change inside a flow is a slide inside that same frame.
 */
export function AuthLayout() {
  const routeId = useRouterState({
    select: (state) => state.matches.at(-1)?.routeId,
  })
  const [mark, setMark] = useState<AuthMarkKind>("logo")
  const entering = useEntering(routeId)
  const Flow = routeId ? FLOWS[routeId] : undefined

  return (
    <AuthShell>
      <LazyMotion features={loadAnimationFeatures} strict>
        <AuthMarkContext value={setMark}>
          <AuthEnteringContext value={entering}>
            <div className="flex flex-col gap-5">
              <MarkSlot kind={mark} entering={entering} />
              <AnimatedHeight>
                <StepTransition stepKey={routeId ?? "none"} distance={0}>
                  {Flow ? <Flow /> : null}
                </StepTransition>
              </AnimatedHeight>
            </div>
          </AuthEnteringContext>
        </AuthMarkContext>
      </LazyMotion>
    </AuthShell>
  )
}
