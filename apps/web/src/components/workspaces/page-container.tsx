import type { ReactNode } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * The one column every shell page sits in (home, settings, account):
 * centered, 768px at most, one gap between its blocks. The shell already
 * pads the page, so nothing here adds padding of its own.
 */
export function PageContainer({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn("mx-auto flex w-full max-w-3xl flex-col gap-8", className)}
    >
      {children}
    </div>
  )
}
