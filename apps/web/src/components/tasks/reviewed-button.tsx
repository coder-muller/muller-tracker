import { IconEye } from "@tabler/icons-react"
import type { PrStatus } from "api/github-shared"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import { useAcceptReviewedHead } from "@/lib/github/queries"

/** The task and link a "Já revisei" is for. */
export type ReviewTarget = { taskId: string; prUrl: string }

/** Whether the person may say they reviewed the new commits: the PR moved and they can merge. */
export function canAcceptHead(status: PrStatus): boolean {
  return (
    status.blockers.some((blocker) => blocker.code === "head_moved") &&
    !status.blockers.some((blocker) => blocker.code === "no_permission")
  )
}

/**
 * "Já revisei as mudanças": the PR got commits after the review and the
 * person looked at them. It records the head on screen as the reviewed one,
 * which lifts the "PR mudou" blocker.
 */
export function ReviewedButton({
  target,
  status,
  className,
}: {
  target: ReviewTarget
  status: PrStatus
  className?: string
}) {
  const accept = useAcceptReviewedHead()
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={accept.isPending}
      className={cn("max-sm:h-11", className)}
      onClick={() =>
        accept.mutate({
          taskId: target.taskId,
          prUrl: target.prUrl,
          headSha: status.headSha,
        })
      }
    >
      {accept.isPending ? (
        <Spinner className="size-3.5" />
      ) : (
        <IconEye aria-hidden />
      )}
      Já revisei as mudanças
    </Button>
  )
}
