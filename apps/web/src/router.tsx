import { createRouter } from "@tanstack/react-router"

import { getSession } from "@/lib/auth/session"
import { markFirstScreenReady } from "@/lib/idle"
import { matchPage, NOT_FOUND_TITLE } from "@/lib/seo/pages"
import { routeTree } from "@/routeTree.gen"

export const router = createRouter({
  routeTree,
  context: { getSession },
  // Hovering or focusing a link warms its code and its guards.
  defaultPreload: "intent",
})

// The server bakes each page's title into its HTML; this keeps the tab title
// right on client-side navigation.
router.subscribe("onResolved", ({ toLocation }) => {
  document.title = matchPage(toLocation.pathname)?.title ?? NOT_FOUND_TITLE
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
