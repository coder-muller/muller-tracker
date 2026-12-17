import { describe, expect, test } from "bun:test"

import { otpSendBucket } from "./send-limits"

describe("otpSendBucket", () => {
  test("ignores case and surrounding workspaces", () => {
    expect(otpSendBucket("  Ana@Example.COM ", "sign-in")).toBe(
      otpSendBucket("ana@example.com", "sign-in")
    )
  })

  test("keeps addresses apart", () => {
    expect(otpSendBucket("a@example.com", "sign-in")).not.toBe(
      otpSendBucket("b@example.com", "sign-in")
    )
  })

  test("keeps code types apart, so open flows cannot drain session ones", () => {
    const types = [
      "sign-in",
      "forget-password",
      "email-verification",
      "change-email",
    ]
    const buckets = types.map((type) => otpSendBucket("a@example.com", type))
    expect(new Set(buckets).size).toBe(types.length)
  })
})
