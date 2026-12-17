import { describe, expect, test } from "bun:test"

import { maskOtpStatus } from "./mask-otp-status"

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

describe("maskOtpStatus", () => {
  test("turns a masked 403 on a code route into 400", async () => {
    const res = await maskOtpStatus(
      "/api/auth/email-otp/verify-email",
      json({ code: "INVALID_OTP", message: "Invalid OTP" }, 403)
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      code: "INVALID_OTP",
      message: "Invalid OTP",
    })
  })

  test("leaves other 403s alone", async () => {
    const res = await maskOtpStatus(
      "/api/auth/email-otp/verify-email",
      json({ code: "INVALID_ORIGIN" }, 403)
    )
    expect(res.status).toBe(403)
  })

  test("leaves routes without codes alone", async () => {
    const res = await maskOtpStatus(
      "/api/auth/sign-in/email",
      json({ code: "INVALID_OTP" }, 403)
    )
    expect(res.status).toBe(403)
  })
})
