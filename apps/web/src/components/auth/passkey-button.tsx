import type { ComponentProps } from "react"
import { IconFingerprint } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

/**
 * Outline button like `OutlineButton`, with a fingerprint that hands its
 * 16px slot to the spinner while the browser prompt is open: same width,
 * nothing moves.
 */
export function PasskeyButton({
  pending,
  disabled,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size"> & {
  pending?: boolean
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className={cn(
        "h-11 w-full rounded-lg",
        pending && "disabled:opacity-70",
        className
      )}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      <span className="relative size-4 shrink-0" aria-hidden>
        <IconFingerprint
          className={cn(
            "absolute inset-0 transition-opacity duration-150 ease-out motion-reduce:transition-none",
            pending && "opacity-0"
          )}
        />
        <Spinner
          role="presentation"
          aria-hidden
          className={cn(
            "absolute inset-0 transition-opacity duration-150 ease-out motion-reduce:transition-none",
            !pending && "opacity-0"
          )}
        />
      </span>
      {children}
    </Button>
  )
}
