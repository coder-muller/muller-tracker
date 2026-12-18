import { createFileRoute, redirect } from "@tanstack/react-router"

/** The account left the settings: old links and bookmarks land on /account. */
export const Route = createFileRoute("/_authed/_shell/settings/account")({
  beforeLoad: ({ location }) => {
    throw redirect({
      to: "/account",
      hash: location.hash || undefined,
      replace: true,
    })
  },
})
