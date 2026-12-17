import { describe, expect, test } from "bun:test"

import { shouldPrepare } from "./index"

describe("shouldPrepare", () => {
  test("prepares ordinary statements", () => {
    expect(shouldPrepare('select "id" from "events" where "id" = $1')).toBe(
      true
    )
  })

  test("leaves text search to a plan made for its terms", () => {
    expect(
      shouldPrepare(
        'select "id" from "events" where "events"."search_text" like $1'
      )
    ).toBe(false)
  })
})
