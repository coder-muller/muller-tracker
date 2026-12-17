import { lazyComponent } from "@/lib/lazy-component"

/** The switcher's popover content as a chunk of its own (see the panel). */
const panel = lazyComponent(() =>
  import("@/components/shell/workspace-switcher-panel").then(
    (module) => module.WorkspaceSwitcherPanel
  )
)

export const LazyWorkspaceSwitcherPanel = panel.Component
export const preloadWorkspaceSwitcherPanel = panel.preload
