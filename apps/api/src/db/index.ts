import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import { getEnv } from "../env"
import * as schema from "./schema"

/**
 * Whether a statement is prepared on the server (parsed and planned once per
 * connection, then reused). Drizzle only prepares queries given a name, so
 * every statement would otherwise be parsed and planned on each request,
 * which costs more than running most of them. Text search is the exception:
 * how selective a term is decides its plan, and a reused generic plan cannot
 * see the term.
 */
export function shouldPrepare(query: string) {
  return !query.includes('"search_text"')
}

function createDb() {
  // A UTC session keeps timestamp DB defaults in UTC.
  const client = postgres(getEnv().DATABASE_URL, {
    connection: { TimeZone: "UTC" },
    // Explicit instead of library defaults. Postgres allows 100 connections
    // by default and the realtime listener holds one more; 10 per process
    // was as fast as 5 and 20 under 20 clients: the load is CPU, not the pool.
    max: 10,
    // Seconds. Idle connections are released after a minute; a dead server
    // fails a connect after 10 s instead of the default 30.
    idle_timeout: 60,
    connect_timeout: 10,
  })
  // Every query Drizzle runs outside a transaction goes through `unsafe`.
  const unsafe = client.unsafe.bind(client)
  client.unsafe = (query, parameters, options) =>
    unsafe(query, parameters, {
      ...options,
      prepare: options?.prepare === true || shouldPrepare(query),
    })
  return drizzle({ client, schema })
}

let instance: ReturnType<typeof createDb> | undefined

/** Lazy singleton: importing the app must not open a database connection. */
export function getDb() {
  instance ??= createDb()
  return instance
}
