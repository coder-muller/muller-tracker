import { lazyComponent } from "@/lib/lazy-component"

/**
 * The passkey offer, its dialog and the passkey calls behind it: a chunk of
 * its own. The card only appears after the passkeys list answers and its own
 * 400ms delay, so loading it once the first screen is ready and the browser is idle shows
 * it just the same.
 */
const nudge = lazyComponent(() =>
  import("@/components/shell/passkey-nudge").then(
    (module) => module.PasskeyNudge
  )
)

export const LazyPasskeyNudge = nudge.Component
export const preloadPasskeyNudge = nudge.preload
