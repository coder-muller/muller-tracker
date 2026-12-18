import { z } from "zod"

import { getEnv } from "../env"

/** A path of this web app (never another site): `/projects/CAL/12`, with an optional query. */
const returnTo = z
  .string()
  .max(200)
  .regex(/^\/(?![/\\])[A-Za-z0-9\-._~!$&'()*+,;=:@%/?#]*$/)
  .optional()

export const startBody = z.strictObject({ returnTo })

/** The browser origin of the app (the Vite server in development). */
export function webOrigin() {
  return getEnv().BETTER_AUTH_URL.replace(/\/+$/, "")
}

/** Where a callback sends the browser back: a page of the web app, with the result in the query. */
export function backTo(
  path: string,
  result: "configured" | "connected" | "installed" | "updated" | "error",
  reason?: string
) {
  const url = new URL(`${webOrigin()}${path}`)
  url.searchParams.set("github", result)
  if (reason) url.searchParams.set("reason", reason)
  return url.toString()
}
