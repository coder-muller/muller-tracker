import type { ComponentProps } from "react"
import { createLink } from "@tanstack/react-router"

import { cn } from "@workspace/ui/lib/utils"

/**
 * The class of every quiet text action: muted, ink on hover. The `after`
 * grows the hit area to 44px high without moving the text.
 */
const authLinkClass =
  "relative rounded-sm text-sm text-muted-foreground underline-offset-4 outline-none transition-colors duration-150 after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"

function Anchor({ className, children, ...props }: ComponentProps<"a">) {
  return (
    <a className={cn(authLinkClass, className)} {...props}>
      {children}
    </a>
  )
}

/** Secondary actions are text links, never extra buttons. */
export const AuthLink = createLink(Anchor)

/** The same link, for an action that stays on the page. */
export function AuthTextButton({
  className,
  type = "button",
  ...props
}: ComponentProps<"button">) {
  return (
    <button type={type} className={cn(authLinkClass, className)} {...props} />
  )
}
