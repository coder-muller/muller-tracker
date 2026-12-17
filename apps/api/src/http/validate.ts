import { validator } from "hono/validator"
import type { z } from "zod"

import { ApiError } from "./errors"

/**
 * JSON body validated with zod. The parsed value is what `hc<AppType>` infers
 * for the request, so the web gets typed bodies without a second schema.
 */
export function jsonBody<T extends z.ZodType>(schema: T) {
  return validator("json", (value): z.output<T> => {
    const parsed = schema.safeParse(value)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      // A refine may name its own error code in `params.apiCode`.
      const apiCode =
        issue?.code === "custom" && typeof issue.params?.apiCode === "string"
          ? issue.params.apiCode
          : "INVALID_INPUT"
      throw new ApiError(
        400,
        apiCode,
        issue
          ? `${issue.path.join(".") || "body"}: ${issue.message}`
          : "Invalid body"
      )
    }
    return parsed.data
  })
}

/** Query string validated with zod, typed for `hc<AppType>` like `jsonBody`. */
export function queryParams<T extends z.ZodType>(schema: T) {
  return validator("query", (value): z.output<T> => {
    const parsed = schema.safeParse(value)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new ApiError(
        400,
        "INVALID_INPUT",
        issue
          ? `${issue.path.join(".") || "query"}: ${issue.message}`
          : "Invalid query"
      )
    }
    return parsed.data
  })
}
