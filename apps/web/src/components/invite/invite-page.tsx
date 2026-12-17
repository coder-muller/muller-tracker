import { useEffect, useState } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { LazyMotion, domAnimation } from "motion/react"

import { cn } from "@workspace/ui/lib/utils"

import {
  ENTRANCE_DONE_MS,
  ENTRANCE_LEAD,
  ENTRANCE_MARK,
} from "@/components/auth/auth-motion"
import { AuthShell } from "@/components/auth/auth-shell"
import {
  AnimatedHeight,
  StepTransition,
} from "@/components/auth/step-transition"
import { InviteBody } from "@/components/invite/invite-body"
import { LogoMark } from "@/components/logo"
import { useInvitationPreview } from "@/lib/workspaces/queries"

/**
 * The page behind the link in the invitation e-mail: public, so it works
 * signed in or out. The mark, the one entrance and the frame are the auth
 * pages'; what sits inside crossfades as the answer arrives (skeleton, then
 * the card) and as the person acts (accept, then the confirmation).
 */
export function InvitePage({ invitationId }: { invitationId: string }) {
  const preview = useInvitationPreview(invitationId)
  const navigate = useNavigate()
  const [entering, setEntering] = useState(true)
  const [joined, setJoined] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setEntering(false), ENTRANCE_DONE_MS)
    return () => window.clearTimeout(timer)
  }, [])

  const stage = joined
    ? "joined"
    : preview.isPending
      ? "loading"
      : preview.isError
        ? "error"
        : preview.data.status

  return (
    <AuthShell>
      <LazyMotion features={domAnimation} strict>
        <div className="flex flex-col gap-6">
          <div className="flex h-14 items-center justify-center">
            <Link
              to="/"
              aria-label="Início"
              className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <LogoMark
                className={cn(
                  "size-9 text-foreground",
                  entering && ENTRANCE_MARK
                )}
              />
            </Link>
          </div>
          <AnimatedHeight>
            <StepTransition stepKey={stage} distance={0}>
              <div className={cn(entering && ENTRANCE_LEAD)}>
                <InviteBody
                  invitationId={invitationId}
                  preview={preview.data}
                  loading={preview.isPending}
                  failed={preview.isError}
                  onRetry={() => void preview.refetch()}
                  joinedName={joined}
                  onJoined={setJoined}
                  onOpenApp={() => void navigate({ to: "/inbox" })}
                />
              </div>
            </StepTransition>
          </AnimatedHeight>
        </div>
      </LazyMotion>
    </AuthShell>
  )
}
