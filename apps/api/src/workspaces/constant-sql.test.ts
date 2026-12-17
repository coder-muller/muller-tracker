import { describe, expect, test } from "bun:test"
import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import { members } from "../db/schema"
import * as schema from "../db/schema"
import { anyOf } from "./db"

// Never connects: only builds SQL.
const db = drizzle({ client: postgres("postgres://x@localhost/x"), schema })

const anySql = (ids: string[]) =>
  db
    .select({ id: members.id })
    .from(members)
    .where(anyOf(members.id, ids))
    .toSQL()

describe("constant SQL text", () => {
  test("anyOf keeps one placeholder for any length", () => {
    expect(anySql([]).sql).toBe(anySql(["a", "b", "c"]).sql)
  })
})
