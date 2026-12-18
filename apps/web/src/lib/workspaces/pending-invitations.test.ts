import { describe, expect, test } from "bun:test"

import { isPendingInvitation, withArrivals } from "./pending-invitations"

const NOW = Date.parse("2026-12-18T12:00:00Z")

describe("isPendingInvitation", () => {
  test("an invitation that expires later is still pending", () => {
    expect(
      isPendingInvitation({ expiresAt: "2026-12-20T12:00:00Z" }, NOW)
    ).toBe(true)
  })

  test("an invitation past its expiry is not, so the count does not show it", () => {
    expect(
      isPendingInvitation({ expiresAt: "2026-12-17T12:00:00Z" }, NOW)
    ).toBe(false)
  })

  test("an invitation expiring this very instant is already gone", () => {
    expect(
      isPendingInvitation({ expiresAt: "2026-12-18T12:00:00Z" }, NOW)
    ).toBe(false)
  })
})

describe("withArrivals", () => {
  const a = { id: "a" }
  const b = { id: "b" }
  const c = { id: "c" }

  test("the first answer becomes the list", () => {
    expect(withArrivals(null, [a, b])).toEqual([a, b])
  })

  test("a refetch that brings nothing new keeps the list as it is", () => {
    const shown = [a, b]
    expect(withArrivals(shown, [b, a])).toBe(shown)
  })

  test("an invitation that arrived goes on top", () => {
    expect(withArrivals([a, b], [c, a, b])).toEqual([c, a, b])
  })

  test("a row answered on the page stays although the server no longer lists it", () => {
    expect(withArrivals([a, b], [b])).toEqual([a, b])
  })

  test("an arrival that is answered here is kept, not dropped", () => {
    const shown = withArrivals([a], [c, a])
    expect(withArrivals(shown, [a])).toEqual([c, a])
  })
})
