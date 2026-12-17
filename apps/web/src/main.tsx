import "@/lib/zod-jitless"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { RouterProvider } from "@tanstack/react-router"

import "@workspace/ui/globals.css"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { watchChunkLoadErrors } from "@/lib/chunk-reload"
import { router } from "@/router"

// Before anything lazy loads: a deploy may have removed this tab's chunks.
watchChunkLoadErrors()

// Fetch the matched routes' code while the session check runs (a failure is
// reported by the normal navigation, which retries).
for (const route of router.getMatchedRoutes(window.location.pathname)[0]) {
  void router.loadRouteChunk(route)?.catch(() => {})
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <RouterProvider router={router} />
    </ThemeProvider>
  </StrictMode>
)
