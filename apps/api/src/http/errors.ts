import type { Context } from "hono"
import { HTTPException } from "hono/http-exception"
import type { ContentfulStatusCode } from "hono/utils/http-status"

/**
 * Every custom route answers failures as `{ code, message }`; the web maps
 * `code` to pt-BR copy, so `message` is only for logs and developers.
 */
export class ApiError extends Error {
  readonly status: ContentfulStatusCode
  readonly code: string
  readonly extra: Record<string, unknown>

  constructor(
    status: 400 | 401 | 403 | 404 | 409 | 429 | 502,
    code: string,
    message: string,
    extra: Record<string, unknown> = {}
  ) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

/**
 * drizzle's query errors carry the bound SQL params in `message`, so those
 * are logged without it: name, postgres code and the stack frames only.
 */
function logUnexpected(error: Error) {
  if (error.name !== "DrizzleQueryError") {
    console.error(error)
    return
  }
  const cause: unknown = error.cause
  const code =
    cause && typeof cause === "object" && "code" in cause
      ? String(cause.code)
      : "unknown"
  const frames = (error.stack ?? "")
    .split("\n")
    .filter((line) => line.trimStart().startsWith("at "))
    .join("\n")
  console.error(`[db] ${error.name} code=${code}\n${frames}`)
}

/** Turns anything a route can throw into the uniform error body. */
export function handleError(error: Error, c: Context) {
  if (error instanceof ApiError) {
    return c.json(
      { code: error.code, message: error.message, ...error.extra },
      error.status
    )
  }

  // Malformed JSON and similar failures raised by Hono itself.
  if (error instanceof HTTPException && error.status < 500) {
    return c.json(
      { code: "INVALID_INPUT", message: error.message },
      error.status
    )
  }

  logUnexpected(error)
  return c.json(
    { code: "INTERNAL_ERROR", message: "Internal Server Error" },
    500
  )
}
