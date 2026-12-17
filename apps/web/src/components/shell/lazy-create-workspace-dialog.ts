import { lazyComponent } from "@/lib/lazy-component"

/**
 * "Criar workspace" and its form (the logo editor and the image libraries it
 * brings are the bulk): a chunk of its own, loaded after first paint and on
 * intent (the switcher's hover, focus and opening).
 */
const dialog = lazyComponent(() =>
  import("@/components/shell/create-workspace-dialog").then(
    (module) => module.CreateWorkspaceDialog
  )
)

export const LazyCreateWorkspaceDialog = dialog.Component
export const preloadCreateWorkspaceDialog = dialog.preload
