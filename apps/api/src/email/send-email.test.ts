import { describe, expect, test } from "bun:test"

import { formatEmailLog } from "./send-email"

describe("formatEmailLog", () => {
  test("keeps each header on one line", () => {
    const block = formatEmailLog({
      to: "a@b.co",
      subject: "Ana\nTo: x@y.co",
      text: "corpo",
    })
    expect(block).toContain("Subject: Ana To: x@y.co")
    expect(block.match(/^To: /gm)).toHaveLength(1)
  })
})
