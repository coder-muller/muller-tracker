import type { ReactNode } from "react"
import { QueryClientProvider } from "@tanstack/react-query"

import { AppToaster } from "@/components/shell/app-toaster"
import { queryClient } from "@/lib/query-client"

/** What every screen shares: the query cache and the toaster. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <AppToaster />
    </QueryClientProvider>
  )
}
