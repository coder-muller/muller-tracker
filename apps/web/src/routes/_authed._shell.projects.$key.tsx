import { createFileRoute } from "@tanstack/react-router"

/** One project (drawn by the Trilho above). */
export const Route = createFileRoute("/_authed/_shell/projects/$key")({})
