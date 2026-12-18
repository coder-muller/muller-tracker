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
  const none = () => false
  const heldIds =
    (...ids: string[]) =>
    (id: string) =>
      ids.includes(id)

  test("the first answer becomes the list", () => {
    expect(withArrivals(null, [a, b], none)).toEqual([a, b])
  })

  test("a refetch that brings nothing new keeps the list as it is", () => {
    const shown = [a, b]
    expect(withArrivals(shown, [b, a], none)).toBe(shown)
  })

  test("an invitation that arrived goes on top", () => {
    expect(withArrivals([a, b], [c, a, b], none)).toEqual([c, a, b])
  })

  test("an arrival goes on top even when a row was dropped at the same time", () => {
    expect(withArrivals([a, b], [c, b], none)).toEqual([c, b])
  })

  test("an unanswered row the server revoked or expired leaves the list", () => {
    expect(withArrivals([a, b], [b], none)).toEqual([b])
  })

  test("a row answered on the page stays although the server no longer lists it", () => {
    expect(withArrivals([a, b], [b], heldIds("a"))).toEqual([a, b])
  })

  test("an arrival that is answered here is kept, not dropped", () => {
    const shown = withArrivals([a], [c, a], none)
    expect(withArrivals(shown, [a], heldIds("c"))).toEqual([c, a])
  })
})
