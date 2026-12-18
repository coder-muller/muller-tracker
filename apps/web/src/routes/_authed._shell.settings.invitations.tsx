import { createFileRoute, redirect } from "@tanstack/react-router"

/** The invitations left the settings: old links and bookmarks land on /invitations. */
export const Route = createFileRoute("/_authed/_shell/settings/invitations")({
  beforeLoad: ({ location }) => {
    throw redirect({
      to: "/invitations",
      hash: location.hash || undefined,
      replace: true,
    })
  },
})
