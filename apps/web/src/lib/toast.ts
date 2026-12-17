/**
 * The one place the web imports `sonner` from. The `Toaster` itself lives in
 * `@workspace/ui/components/sonner`; screens call `toast(...)`,
 * `toast.success(...)` and `toast.error(...)` from here, and the toaster
 * mounted by `AppProviders` shows them.
 */
import { toast as sonner } from "sonner"

/** An empty message (a failure handled elsewhere, e.g. a refresh) shows nothing. */
function error(...args: Parameters<typeof sonner.error>) {
  if (args[0] === "") return undefined
  return sonner.error(...args)
}

export const toast = Object.assign(
  (...args: Parameters<typeof sonner>) => sonner(...args),
  sonner,
  { error }
)
