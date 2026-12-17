import { Hono, type Context } from "hono"
import { bodyLimit } from "hono/body-limit"

import { handleError } from "./http/errors"

/** Every body here is a few fields of JSON; 64 KB is far past honest use. */
const MAX_BODY_BYTES = 64 * 1024

const payloadTooLarge = (c: Context) =>
  c.json(
    { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large" },
    413
  )
const defaultBodyLimit = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: payloadTooLarge,
})

/**
 * One chained expression so `AppType` carries every route's request and
 * response types for `hc<AppType>` in the web app.
 */
export const app = new Hono()
  .basePath("/api")
  .onError(handleError)
  .use(defaultBodyLimit)
  .get("/health", (c) => c.json({ status: "ok" }))

export type AppType = typeof app
