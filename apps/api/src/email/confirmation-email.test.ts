import { describe, expect, test } from "bun:test"

import { confirmationEmailHtml } from "./confirmation-email"

describe("confirmation email", () => {
  test("escapes the code in HTML", () => {
    const html = confirmationEmailHtml({
      code: "<script>x</script>",
      action: "delete-account",
    })
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script&gt;")
  })
})
