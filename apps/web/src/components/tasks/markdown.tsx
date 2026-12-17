import { lazy, Suspense } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * The Markdown of a task or a comment. The parser and the sanitizer are a
 * chunk of their own (nothing before a task is opened needs them); until it
 * arrives the plain text holds the place, so the page does not jump.
 */
const MarkdownRender = lazy(() => import("@/components/tasks/markdown-render"))

export function preloadMarkdown() {
  void import("@/components/tasks/markdown-render")
}

export function Markdown({
  source,
  className,
}: {
  source: string
  className?: string
}) {
  return (
    <Suspense
      fallback={
        <div className={cn("break-words whitespace-pre-wrap", className)}>
          {source}
        </div>
      }
    >
      <MarkdownRender source={source} className={className} />
    </Suspense>
  )
}
