import { createRouter } from "@tanstack/react-router"

import { getSession } from "@/lib/auth/session"
import { markFirstScreenReady } from "@/lib/idle"
import { titleFor } from "@/lib/seo/pages"
import { routeTree } from "@/routeTree.gen"

export const router = createRouter({
  routeTree,
  context: { getSession },
  // Hovering or focusing a link warms its code and its guards.
  defaultPreload: "intent",
})

// The server bakes each page's title into its HTML, but a task's code is not
// in it: name the tab now, before the session check resolves the first route,
// and keep it right on client-side navigation.
document.title = titleFor(window.location.pathname)
router.subscribe("onResolved", ({ toLocation }) => {
  document.title = titleFor(toLocation.pathname)
})

// No screen loads data that the first paint waits for: every page is ready
// once rendered (a screen that does can signal itself instead).
const FIRST_RENDER_GRACE_MS = 1000
router.subscribe("onRendered", () => {
  window.setTimeout(markFirstScreenReady, FIRST_RENDER_GRACE_MS)
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
