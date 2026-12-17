import { describe, expect, test } from "bun:test"
import { APIError } from "better-auth/api"
import { Hono } from "hono"

import { ApiError, handleError } from "./errors"

const route = (error: Error) =>
  new Hono().onError(handleError).get("/", () => {
    throw error
  })

describe("handleError", () => {
  test("an ApiError keeps its status, code and extra fields", async () => {
    const res = await route(
      new ApiError(409, "CONFLICT", "Already there", { field: "name" })
    ).request("/")
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      code: "CONFLICT",
      message: "Already there",
      field: "name",
    })
  })

  test("a better-auth error keeps its own status and code", async () => {
    const res = await route(
      APIError.from("FORBIDDEN", { code: "BANNED_USER", message: "Suspended" })
    ).request("/")
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      code: "BANNED_USER",
      message: "Suspended",
    })
  })

  test("anything else is a 500 that leaks nothing", async () => {
    const original = console.error
    console.error = () => {}
    try {
      const res = await route(new Error("secret detail")).request("/")
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({
        code: "INTERNAL_ERROR",
        message: "Internal Server Error",
      })
    } finally {
      console.error = original
    }
  })
})
