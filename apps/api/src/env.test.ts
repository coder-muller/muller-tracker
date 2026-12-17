import { describe, expect, test } from "bun:test"

import { envSchema } from "./env"

const valid = {
  NODE_ENV: "development",
  DATABASE_URL: "postgres://u@localhost:5432/db?schema=public",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:5173",
  R2_ACCOUNT_ID: "account",
  R2_ACCESS_KEY_ID: "key",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_BUCKET: "tracker-images",
}

const production = {
  ...valid,
  NODE_ENV: "production",
  BETTER_AUTH_URL: "https://tracker.example.com",
  RESEND_API_KEY: "re_x",
}

describe("envSchema", () => {
  test("applies defaults and strips the prisma-style schema param", () => {
    const parsed = envSchema.parse(valid)
    expect(parsed.DATABASE_URL).toBe("postgres://u@localhost:5432/db")
    expect(parsed.EMAIL_FROM).toBe("Müller Tracker <tracker@muller.sh>")
    expect(parsed.RESEND_API_KEY).toBeUndefined()
  })

  test("prints emails in development and test without a key, sends with one", () => {
    for (const NODE_ENV of ["development", "test"]) {
      expect(envSchema.parse({ ...valid, NODE_ENV }).EMAIL_DELIVERY).toBe(
        "console"
      )
      expect(
        envSchema.parse({ ...valid, NODE_ENV, RESEND_API_KEY: "re_x" })
          .EMAIL_DELIVERY
      ).toBe("resend")
    }
  })

  test("EMAIL_DELIVERY=console wins over a key in development", () => {
    const parsed = envSchema.parse({
      ...valid,
      RESEND_API_KEY: "re_x",
      EMAIL_DELIVERY: "console",
    })
    expect(parsed.EMAIL_DELIVERY).toBe("console")
  })

  test("console delivery needs a local BETTER_AUTH_URL", () => {
    for (const BETTER_AUTH_URL of [
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://[::1]:5173",
    ]) {
      expect(envSchema.safeParse({ ...valid, BETTER_AUTH_URL }).success).toBe(
        true
      )
    }
    const remote = "https://tracker.example.com"
    expect(
      envSchema.safeParse({ ...valid, BETTER_AUTH_URL: remote }).success
    ).toBe(false)
    expect(
      envSchema.safeParse({
        ...valid,
        BETTER_AUTH_URL: remote,
        RESEND_API_KEY: "re_x",
      }).success
    ).toBe(true)
  })

  test("resend without a key is rejected", () => {
    expect(
      envSchema.safeParse({ ...valid, EMAIL_DELIVERY: "resend" }).success
    ).toBe(false)
  })

  test("any environment but development and test refuses console delivery", () => {
    for (const NODE_ENV of ["production", "staging", "prod", "", undefined]) {
      expect(
        envSchema.safeParse({
          ...production,
          NODE_ENV,
          RESEND_API_KEY: undefined,
        }).success
      ).toBe(false)
      expect(
        envSchema.safeParse({
          ...production,
          NODE_ENV,
          EMAIL_DELIVERY: "console",
        }).success
      ).toBe(false)
      expect(envSchema.safeParse({ ...production, NODE_ENV }).success).toBe(
        true
      )
    }
  })

  test("outside development and test the default delivery is resend", () => {
    expect(envSchema.parse(production).EMAIL_DELIVERY).toBe("resend")
    expect(
      envSchema.parse({ ...production, NODE_ENV: undefined }).EMAIL_DELIVERY
    ).toBe("resend")
  })

  test("requires an https BETTER_AUTH_URL outside development and test", () => {
    expect(
      envSchema.safeParse({
        ...production,
        BETTER_AUTH_URL: "http://tracker.example.com",
      }).success
    ).toBe(false)
    expect(
      envSchema.safeParse({
        ...production,
        NODE_ENV: undefined,
        BETTER_AUTH_URL: "http://tracker.example.com",
      }).success
    ).toBe(false)
    expect(envSchema.safeParse({ ...valid, NODE_ENV: "test" }).success).toBe(
      true
    )
  })

  test("rejects a short secret", () => {
    expect(
      envSchema.safeParse({ ...valid, BETTER_AUTH_SECRET: "short" }).success
    ).toBe(false)
  })
})
