import {
  IconGitMerge,
  IconGitPullRequest,
  IconGitPullRequestClosed,
  IconGitPullRequestDraft,
} from "@tabler/icons-react"
import type { ChecksState, PrState } from "api/github-shared"

import { cn } from "@workspace/ui/lib/utils"

import type { CheckTone } from "@/lib/github/review"

const STATE_COLOR: Record<PrState, string> = {
  open: "text-pr-open",
  merged: "text-pr-merged",
  closed: "text-pr-closed",
  draft: "text-muted-foreground",
}

/** The pull request mark in its state's colour; the colour eases when the state changes. */
export function PrGlyph({
  state,
  className,
}: {
  state: PrState | null
  className?: string
}) {
  const classes = cn(
    "size-3.5 shrink-0 transition-colors duration-200 ease-(--ease-out-strong) motion-reduce:transition-none",
    state ? STATE_COLOR[state] : "text-muted-foreground",
    className
  )
  if (state === "merged")
    return <IconGitMerge aria-hidden className={classes} />
  if (state === "closed") {
    return <IconGitPullRequestClosed aria-hidden className={classes} />
  }
  if (state === "draft") {
    return <IconGitPullRequestDraft aria-hidden className={classes} />
  }
  return <IconGitPullRequest aria-hidden className={classes} />
}

export function MergedGlyph({ className }: { className?: string }) {
  return <IconGitMerge aria-hidden className={className} />
}

const DOT: Record<Exclude<ChecksState, "none">, string> = {
  success: "bg-check-pass",
  failure: "bg-check-fail",
  pending: "bg-check-run motion-safe:animate-breathe",
}

const DOT_LABEL: Record<Exclude<ChecksState, "none">, string> = {
  success: "Checks passaram",
  failure: "Checks falhando",
  pending: "Checks rodando",
}

/** The checks as one dot beside the PR: pass, running (breathing) or failing. */
export function ChecksDot({
  state,
  className,
}: {
  state: ChecksState
  className?: string
}) {
  if (state === "none") return null
  return (
    <span
      className={cn(
        "ml-0.5 size-[7px] shrink-0 rounded-full",
        DOT[state],
        className
      )}
    >
      <span className="sr-only">{DOT_LABEL[state]}</span>
    </span>
  )
}

/** One check of the list: a tinted disc with its mark, or a dashed ring while it runs. */
export function CheckGlyph({
  tone,
  className,
}: {
  tone: CheckTone
  className?: string
}) {
  const classes = cn("size-3.5 shrink-0", className)
  if (tone === "pass") {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden
        className={cn(classes, "text-check-pass")}
      >
        <circle cx="8" cy="8" r="6.5" fill="currentColor" opacity=".15" />
        <path
          d="M5.2 8.2l1.9 1.9l3.8-4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (tone === "fail") {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden
        className={cn(classes, "text-check-fail")}
      >
        <circle cx="8" cy="8" r="6.5" fill="currentColor" opacity=".15" />
        <path
          d="M6 6l4 4M10 6l-4 4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  if (tone === "run") {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden
        className={cn(classes, "text-check-run")}
      >
        <circle
          cx="8"
          cy="8"
          r="5.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeDasharray="3 2.4"
        />
      </svg>
    )
  }
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      className={cn(classes, "text-muted-foreground/70")}
    >
      <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M5.5 8h5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}
