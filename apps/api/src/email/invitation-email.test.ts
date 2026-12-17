import { describe, expect, test } from "bun:test"

import {
  formatExpiry,
  invitationEmailHtml,
  invitationEmailText,
  invitationUrl,
  type InvitationEmailInput,
} from "./invitation-email"

const input: InvitationEmailInput = {
  inviterName: "Ana Souza",
  workspaceName: "Casa da Praia",
  preset: "full",
  url: "http://localhost:5173/invite/abc123",
  expiresAt: new Date("2026-12-09T17:30:00Z"),
}

describe("invitation email", () => {
  test("writes the expiry out in pt-BR, in São Paulo time", () => {
    // 17:30 UTC is 14:30 in São Paulo (UTC-3, no daylight saving).
    const text = formatExpiry(input.expiresAt)
    expect(text).toContain("9 de dezembro de 2026")
    expect(text).toContain("14:30")
  })

  test("escapes names and the link in HTML", () => {
    const html = invitationEmailHtml({
      ...input,
      inviterName: "<script>alert(1)</script>",
      workspaceName: 'Casa "<b>"',
      url: 'http://x/invite/"><img src=x>',
    })
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<b>")
    expect(html).not.toContain("<img")
    expect(html).toContain("&lt;script&gt;")
  })

  test("says basic access for the basic preset", () => {
    const body = invitationEmailText({ ...input, preset: "basic" })
    expect(body).toContain("acesso básico")
    expect(body).not.toContain("acesso total")
  })

  test("builds the link on the web origin and encodes the id", () => {
    expect(invitationUrl("http://localhost:5173/anything", "a b/c")).toBe(
      "http://localhost:5173/invite/a%20b%2Fc"
    )
  })
})
