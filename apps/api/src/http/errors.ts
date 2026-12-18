import { isAPIError } from "better-auth/api"
import type { Context } from "hono"
import { HTTPException } from "hono/http-exception"
import type { ContentfulStatusCode } from "hono/utils/http-status"

import { GithubUnavailableError } from "../github/http"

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

const FALLBACK_STATUS = 400

/** Statuses that may carry a JSON body (not 1xx, 204, 205, 304). */
function isContentfulStatus(status: number): status is ContentfulStatusCode {
  return (
    status >= 200 &&
    status <= 599 &&
    status !== 204 &&
    status !== 205 &&
    status !== 304
  )
}

/**
 * drizzle's query errors carry the bound SQL params in `message` (emails,
 * password hashes), so those are logged without it: name, postgres code and
 * the stack frames only.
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

/**
 * Turns anything a route can throw into the uniform error body. better-auth
 * errors keep their own status and code, so its invariants (last owner,
 * limits) reach the client unchanged.
 */
export function handleError(error: Error, c: Context) {
  if (error instanceof ApiError) {
    return c.json(
      { code: error.code, message: error.message, ...error.extra },
      error.status
    )
  }

  // GitHub could not be reached (or answered nothing usable): not our fault, not a crash.
  if (error instanceof GithubUnavailableError) {
    return c.json(
      {
        code: "GITHUB_UNAVAILABLE",
        message: "GitHub is not answering: try again",
      },
      502
    )
  }

  if (isAPIError(error)) {
    const body = error.body as { code?: string; message?: string } | undefined
    const status = isContentfulStatus(error.statusCode)
      ? error.statusCode
      : FALLBACK_STATUS
    return c.json(
      {
        code: body?.code ?? "REQUEST_FAILED",
        message: body?.message ?? error.message,
      },
      status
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
