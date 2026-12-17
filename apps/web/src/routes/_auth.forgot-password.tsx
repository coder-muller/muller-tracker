import { createFileRoute } from "@tanstack/react-router"

// The layout renders the flow, so it can crossfade between auth routes.
export const Route = createFileRoute("/_auth/forgot-password")({})
