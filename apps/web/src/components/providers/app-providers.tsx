import { useEffect, type ReactNode } from "react"
import { QueryClientProvider } from "@tanstack/react-query"

import { AppToaster } from "@/components/shell/app-toaster"
import { queryClient } from "@/lib/query-client"

/**
 * Inside the app, controls are app-sized (36px) on a desktop pointer; the
 * guest pages keep their roomier 44px. Set on <html> so dialogs, which
 * portal out of the page, follow it too. See `data-density` in globals.css.
 */
function useCompactDensity() {
  useEffect(() => {
    const root = document.documentElement
    root.dataset.density = "compact"
    return () => {
      delete root.dataset.density
    }
  }, [])
}

/**
 * What every signed-in screen and the public invite page share: the query
 * cache, the toaster and the app's control density. Mounted by the `_authed`
 * and `invite` route chunks (never both at once), so guest pages do not
 * download either.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  useCompactDensity()

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <AppToaster />
    </QueryClientProvider>
  )
}
