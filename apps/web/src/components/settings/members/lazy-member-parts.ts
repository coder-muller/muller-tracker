import { lazyComponent } from "@/lib/lazy-component"

/**
 * What the members page shows only once something is opened: the access
 * panel (and its sheet) and the ownership transfer flow. They are separate
 * chunks, preloaded after first paint and on intent, so the first open finds
 * them in memory and animates exactly as a bundled one would.
 */
let panelReady = false
let panelModule: Promise<typeof import("./member-access-panel")> | null = null
function loadPanelModule() {
  panelModule ??= import("./member-access-panel").then(
    (module) => {
      panelReady = true
      return module
    },
    (error: unknown) => {
      panelModule = null
      throw error
    }
  )
  return panelModule
}

const shell = lazyComponent(() =>
  loadPanelModule().then((module) => module.MemberAccessShell)
)
const panel = lazyComponent(() =>
  loadPanelModule().then((module) => module.MemberAccessPanel)
)
const transfer = lazyComponent(() =>
  import("@/components/settings/workspace/transfer-dialog").then(
    (module) => module.TransferFlow
  )
)

export const LazyMemberAccessShell = shell.Component
export const LazyMemberAccessPanel = panel.Component
export const LazyTransferFlow = transfer.Component

export function preloadMemberParts() {
  shell.preload()
  panel.preload()
  transfer.preload()
}

/**
 * Runs `open` now when the panel code is loaded, else once it arrives (after
 * the lazy components have recorded it), so the sheet never mounts open
 * behind a Suspense step and always plays its open animation.
 */
export function whenMemberPartsReady(open: () => void) {
  preloadMemberParts()
  if (panelReady) {
    open()
    return
  }
  loadPanelModule().then(
    // Past the microtasks that hand the module to the lazy components.
    () => setTimeout(open, 0),
    () => open()
  )
}
