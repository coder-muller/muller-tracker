import { describe, expect, test } from "bun:test"

import { parseAdminSearch } from "./search"

describe("parseAdminSearch", () => {
  test("keeps a valid tab and period", () => {
    expect(parseAdminSearch({ tab: "activity", range: "30d" })).toEqual({
      tab: "activity",
      range: "30d",
    })
  })

  test("keeps the GitHub tab", () => {
    expect(parseAdminSearch({ tab: "github" })).toEqual({ tab: "github" })
  })

  test("the default period is not written to the URL", () => {
    // Otherwise every visit would carry ?range=7d and defaults would leak.
    expect(parseAdminSearch({ tab: "activity", range: "7d" })).toEqual({
      tab: "activity",
    })
  })

  test("keeps a metric other than the default", () => {
    expect(
      parseAdminSearch({ tab: "activity", range: "30d", metric: "audit" })
    ).toEqual({ tab: "activity", range: "30d", metric: "audit" })
    // The default metric (new accounts) is never written.
    expect(parseAdminSearch({ tab: "activity", metric: "accounts" })).toEqual({
      tab: "activity",
    })
  })

  test("an old or garbage link opens the page on its defaults", () => {
    // A bad param must never break /admin or show an error.
    expect(parseAdminSearch({ tab: "accounts", range: "forever" })).toEqual({})
    expect(parseAdminSearch({ tab: 1, range: ["7d"] })).toEqual({})
    // A metric from the Calendar's days is dropped, not an error.
    expect(parseAdminSearch({ tab: "activity", metric: "events" })).toEqual({
      tab: "activity",
    })
  })
})
