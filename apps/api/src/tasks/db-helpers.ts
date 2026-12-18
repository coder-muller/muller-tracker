import { sql, type SQLWrapper } from "drizzle-orm"

import { ApiError } from "../http/errors"

/** A timestamp as the ISO string the wire carries, made by Postgres itself. */
export const iso = (column: SQLWrapper) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

export function notFound(what = "Task"): never {
  throw new ApiError(404, "NOT_FOUND", `${what} not found`)
}
