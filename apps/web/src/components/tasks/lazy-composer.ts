import { lazyComponent } from "@/lib/lazy-component"

/**
 * "Nova tarefa": its code (the drawer, the dialog, the print handling) loads
 * after first paint and on intent (the button's hover, the C key), so it is
 * there by the time it opens.
 */
const composer = lazyComponent(() =>
  import("@/components/tasks/composer").then((module) => module.Composer)
)

export const LazyComposer = composer.Component
export const preloadComposer = composer.preload
