import { describe, expect, test } from "bun:test"

import { envSchema } from "./env"

const valid = {
  NODE_ENV: "development",
  DATABASE_URL: "postgres://u@localhost:5432/db?schema=public",
}

describe("envSchema", () => {
  test("strips the prisma-style schema param", () => {
    const parsed = envSchema.parse(valid)
    expect(parsed.DATABASE_URL).toBe("postgres://u@localhost:5432/db")
  })

  test("NODE_ENV is optional", () => {
    expect(envSchema.safeParse({ ...valid, NODE_ENV: undefined }).success).toBe(
      true
    )
  })

  test("requires a valid DATABASE_URL", () => {
    expect(
      envSchema.safeParse({ ...valid, DATABASE_URL: undefined }).success
    ).toBe(false)
    expect(
      envSchema.safeParse({ ...valid, DATABASE_URL: "not a url" }).success
    ).toBe(false)
  })
})
