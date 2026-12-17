import { createFileRoute, redirect } from "@tanstack/react-router"

// The layout renders the flow, so it can crossfade between auth routes.
export const Route = createFileRoute("/_auth/reset-password")({
  // A code needs an address to belong to: start from the beginning without one.
  beforeLoad: ({ search }) => {
    if (!search.email) {
      throw redirect({
        to: "/forgot-password",
        search: { next: search.next },
        replace: true,
      })
    }
  },
})
