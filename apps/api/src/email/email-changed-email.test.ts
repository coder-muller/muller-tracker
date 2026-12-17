import { describe, expect, test } from "bun:test"

import { emailChangedHtml } from "./email-changed-email"

describe("email changed notice", () => {
  test("escapes the address in the HTML", () => {
    const html = emailChangedHtml({ newEmail: 'a"<b>@example.com' })
    expect(html).not.toContain("<b>")
    expect(html).toContain("&lt;b&gt;")
  })
})
