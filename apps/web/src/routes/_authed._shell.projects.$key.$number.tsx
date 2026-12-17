import { createFileRoute } from "@tanstack/react-router"

/** One task of a project, shareable as `/projects/CAL/14` (drawn by the Trilho above). */
export const Route = createFileRoute("/_authed/_shell/projects/$key/$number")(
  {}
)
