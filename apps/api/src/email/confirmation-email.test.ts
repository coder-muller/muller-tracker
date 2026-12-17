import { describe, expect, test } from "bun:test"

import {
  confirmationEmailHtml,
  confirmationEmailSubject,
} from "./confirmation-email"

describe("confirmation email", () => {
  test("escapes the code in HTML", () => {
    const html = confirmationEmailHtml({
      code: "<script>x</script>",
      action: "delete-account",
    })
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script&gt;")
  })

  test("removing a passkey has its own subject and says what is removed", () => {
    expect(confirmationEmailSubject("delete-passkey")).toContain("passkey")
    const html = confirmationEmailHtml({
      code: "123456",
      action: "delete-passkey",
    })
    expect(html).toContain("remoção de um passkey")
  })
})
