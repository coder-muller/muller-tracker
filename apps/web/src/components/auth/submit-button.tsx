import type { ComponentProps, ReactNode } from "react"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

/**
 * The label stays exactly where it is; the spinner fades in beside it
 * (outside the flow), so the button never changes width or shifts its text.
 */
function PendingLabel({
  pending,
  children,
}: {
  pending?: boolean
  children: ReactNode
}) {
  return (
    <span className="relative inline-flex items-center">
      {pending ? (
        <span className="absolute top-1/2 right-full mr-2 -translate-y-1/2 animate-quiet-fade">
          <Spinner role="presentation" aria-hidden />
        </span>
      ) : null}
      {children}
    </span>
  )
}

/** Full-width primary button. */
export function SubmitButton({
  pending,
  disabled,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "type"> & { pending?: boolean }) {
  return (
    <Button
      type="submit"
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
      <PendingLabel pending={pending}>{children}</PendingLabel>
    </Button>
  )
}

/** The quieter twin: an outline action beside the submit, same size. */
export function OutlineButton({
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
      <PendingLabel pending={pending}>{children}</PendingLabel>
    </Button>
  )
}
