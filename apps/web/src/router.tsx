import { createRouter } from "@tanstack/react-router"

import { routeTree } from "@/routeTree.gen"

export const router = createRouter({
  routeTree,
  // Hovering or focusing a link warms its code and its guards.
  defaultPreload: "intent",
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
