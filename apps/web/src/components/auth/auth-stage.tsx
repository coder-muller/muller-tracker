import type { ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

import {
  useAuthEntering,
  useAuthMark,
  type AuthMarkKind,
} from "@/components/auth/auth-frame"
import { ENTRANCE_LEAD, ENTRANCE_SUPPORT } from "@/components/auth/auth-motion"
import { AuthHeading } from "@/components/auth/auth-shell"
import {
  StepTransition,
  type StepDirection,
} from "@/components/auth/step-transition"

/**
 * One page of the auth flow: the heading and the form, swapped together as a
 * single pane when `stepKey` changes. The mark above is the layout's; this
 * only says which one it should be.
 *
 * The page entrance (heading, then the form just behind it) is the layout's
 * and only plays on its first mount, so a step change never replays it.
 */
export function AuthStage({
  stepKey,
  direction = 1,
  mark = "logo",
  title,
  description,
  children,
}: {
  stepKey: string
  direction?: StepDirection
  mark?: AuthMarkKind
  title: ReactNode
  description?: ReactNode
  children: ReactNode
}) {
  const entering = useAuthEntering()
  useAuthMark(mark)

  return (
    <StepTransition stepKey={stepKey} direction={direction}>
      <div className="flex flex-col gap-8">
        <div className={cn(entering && ENTRANCE_LEAD)}>
          <AuthHeading title={title} description={description} />
        </div>
        <div className={cn(entering && ENTRANCE_SUPPORT)}>{children}</div>
      </div>
    </StepTransition>
  )
}
