import { describe, expect, test } from "bun:test"

import { snapshotDelta, snapshotOf, workspaceUpdateChanges } from "./record"

describe("workspaceUpdateChanges", () => {
  const current = {
    name: "Casa",
    logo: "a.png",
    markShape: "anel",
    markPalette: "espectro",
  } as const

  test("diffs only the fields that were sent and changed", () => {
    expect(workspaceUpdateChanges(current, { name: "Lar" })).toEqual([
      { field: "name", from: "Casa", to: "Lar" },
    ])
    expect(
      workspaceUpdateChanges(current, { name: "Casa", logo: "a.png" })
    ).toEqual([])
    expect(workspaceUpdateChanges(current, {})).toEqual([])
  })

  test("treats an empty logo as removed", () => {
    expect(workspaceUpdateChanges(current, { logo: "" })).toEqual([
      { field: "logo", from: "a.png", to: null },
    ])
    expect(
      workspaceUpdateChanges({ ...current, logo: null }, { logo: "" })
    ).toEqual([])
  })

  test("the mark is one change, whichever half moved", () => {
    expect(workspaceUpdateChanges(current, { markPalette: "oceano" })).toEqual([
      {
        field: "mark",
        from: { shape: "anel", palette: "espectro" },
        to: { shape: "anel", palette: "oceano" },
      },
    ])
    expect(
      workspaceUpdateChanges(current, { markShape: "elos", markPalette: "aco" })
    ).toEqual([
      {
        field: "mark",
        from: { shape: "anel", palette: "espectro" },
        to: { shape: "elos", palette: "aco" },
      },
    ])
  })

  test("a mark that is sent but equal to the stored one is no change", () => {
    expect(
      workspaceUpdateChanges(current, {
        markShape: "anel",
        markPalette: "espectro",
      })
    ).toEqual([])
  })
})

describe("snapshotOf", () => {
  test("drops nulls, undefined and organizationId, and serializes dates", () => {
    const at = new Date("2026-01-02T03:04:05.000Z")
    expect(
      snapshotOf({
        id: "e1",
        organizationId: "o1",
        title: "A",
        description: null,
        extra: undefined,
        startsAt: at,
        nested: { at, list: [at, 1] },
      })
    ).toEqual({
      id: "e1",
      title: "A",
      startsAt: "2026-01-02T03:04:05.000Z",
      nested: {
        at: "2026-01-02T03:04:05.000Z",
        list: ["2026-01-02T03:04:05.000Z", 1],
      },
    })
  })
})

describe("snapshotDelta", () => {
  test("keeps only changed fields on both sides, nulls included", () => {
    const at = new Date("2026-01-02T00:00:00.000Z")
    expect(
      snapshotDelta(
        { title: "A", note: "n", startsAt: at, updatedAt: 1 },
        { title: "B", note: null, startsAt: new Date(at), updatedAt: 2 }
      )
    ).toEqual({
      before: { title: "A", note: "n" },
      after: { title: "B", note: null },
    })
  })

  test("ignores bookkeeping and given fields, and is null when unchanged", () => {
    expect(
      snapshotDelta(
        { a: 1, updatedAt: 1, createdAt: 1, organizationId: "o1", skip: 1 },
        { a: 1, updatedAt: 2, createdAt: 2, organizationId: "o2", skip: 2 },
        ["skip"]
      )
    ).toBeNull()
  })

  test("compares nested values by content", () => {
    expect(snapshotDelta({ r: { a: [1] } }, { r: { a: [1] } })).toBeNull()
    expect(snapshotDelta({ r: { a: [1] } }, { r: { a: [2] } })).not.toBeNull()
  })
})
