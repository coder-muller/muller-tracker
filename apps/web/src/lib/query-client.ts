import { QueryClient } from "@tanstack/react-query"

import { isApiError } from "@/lib/api"

const STALE_TIME_MS = 30_000

/** A 4xx will answer the same way again; only a flaky network or a 5xx is retried, once. */
function shouldRetry(failureCount: number, error: unknown) {
  if (isApiError(error) && error.status >= 400 && error.status < 500) {
    return false
  }

  return failureCount < 1
}

/**
 * One client for the whole signed-in app (and the public invite page). It is
 * created here, not in main.tsx, so the guest pages never download it: the
 * providers that use it live in the `_authed` and `invite` route chunks.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: STALE_TIME_MS,
      retry: shouldRetry,
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
})
