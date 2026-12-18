import { Toaster } from "@workspace/ui/components/sonner"

import { useTheme } from "@/components/theme-provider"

/** The one toaster. Sonner resolves "system" itself, so the choice passes through. */
export function AppToaster() {
  const { theme } = useTheme()

  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      // On a phone the action footer (44px buttons, 10px padding, home
      // indicator) sits at the bottom: a toast there would cover the very
      // button the person is about to press again.
      mobileOffset={{
        bottom: "calc(env(safe-area-inset-bottom, 0px) + 76px)",
      }}
    />
  )
}
