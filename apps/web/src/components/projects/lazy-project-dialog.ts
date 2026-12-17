import { lazyComponent } from "@/lib/lazy-component"

/**
 * "Novo projeto" / "Editar projeto" and the mark walker with its crop editor
 * (the bulk of it): a chunk of its own, loaded when idle and on intent.
 */
const dialog = lazyComponent(() =>
  import("@/components/projects/project-dialog").then(
    (module) => module.ProjectDialog
  )
)

export const LazyProjectDialog = dialog.Component
export const preloadProjectDialog = dialog.preload
