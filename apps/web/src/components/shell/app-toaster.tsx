import { Toaster } from "@workspace/ui/components/sonner"

import { useTheme } from "@/components/theme-provider"

/** The one toaster. Sonner resolves "system" itself, so the choice passes through. */
export function AppToaster() {
  const { theme } = useTheme()

  return <Toaster theme={theme} position="bottom-right" />
}
