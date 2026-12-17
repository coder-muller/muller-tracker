import { describe, expect, test } from "bun:test"

import { otpEmailHtml } from "./otp-email"

describe("otp email", () => {
  test("escapes the code in HTML", () => {
    const html = otpEmailHtml({
      otp: "<script>x</script>",
      type: "sign-in",
    })
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script&gt;")
  })
})
