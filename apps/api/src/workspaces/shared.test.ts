import { describe, expect, test } from "bun:test"

import {
  ALL_PERMISSIONS,
  canGrant,
  ACCESS_PRESETS,
  DEFAULT_MARK_PALETTE,
  DEFAULT_MARK_SHAPE,
  defaultMarkFor,
  isMarkPalette,
  isMarkShape,
  MARK_PALETTES,
  MARK_SHAPES,
  markOf,
  diffPermissions,
  permissionEntries,
  presetOf,
  sanitizePermissions,
  PERMISSION_CATALOG,
  PERMISSION_RESOURCES,
  statement,
} from "./shared"

describe("canGrant", () => {
  test("allows a subset of what the actor holds", () => {
    expect(
      canGrant(
        { member: ["update", "delete"], invitation: ["create"] },
        { member: ["update"] }
      )
    ).toBe(true)
  })

  test("allows an empty target, even for an actor with nothing", () => {
    expect(canGrant({}, {})).toBe(true)
    expect(canGrant({}, { member: [] })).toBe(true)
  })

  test("rejects an action the actor lacks", () => {
    expect(
      canGrant({ member: ["update"] }, { member: ["update", "delete"] })
    ).toBe(false)
  })

  test("rejects a resource the actor lacks", () => {
    expect(canGrant({ member: ["update"] }, { organization: ["update"] })).toBe(
      false
    )
  })
})

describe("the catalog", () => {
  test("holds no roles resource and deleting a workspace is not in it", () => {
    expect(Object.keys(statement)).not.toContain("ac")
    expect(Object.keys(statement.organization)).toHaveLength(1)
    expect(statement.organization).not.toContain("delete")
    expect(
      PERMISSION_CATALOG.flatMap((entry) =>
        entry.actions.map((action) => `${entry.resource}:${action.action}`)
      )
    ).not.toContain("organization:delete")
  })
})

describe("sanitizePermissions", () => {
  test("drops unknown resources and actions, keeps catalog order", () => {
    expect(
      sanitizePermissions({
        audit: ["read"],
        member: ["update", "explode"],
        ac: ["create"],
        nothing: ["x"],
      })
    ).toEqual({ member: ["update"], audit: ["read"] })
    expect(
      Object.keys(sanitizePermissions({ audit: ["read"], member: ["delete"] }))
    ).toEqual(["member", "audit"])
  })

  test("reads anything that is not an object as empty", () => {
    expect(sanitizePermissions(null)).toEqual({})
    expect(sanitizePermissions("x")).toEqual({})
    expect(sanitizePermissions({ member: "update" })).toEqual({})
  })
})

describe("permissionEntries and diffPermissions", () => {
  test("list resource.action entries in catalog order", () => {
    expect(
      permissionEntries({ audit: ["read"], member: ["update", "delete"] })
    ).toEqual(["member.update", "member.delete", "audit.read"])
  })

  test("report what was added and removed", () => {
    expect(
      diffPermissions(
        { member: ["update"], audit: ["read"] },
        { member: ["update", "delete"], invitation: ["create"] }
      )
    ).toEqual({
      added: ["member.delete", "invitation.create"],
      removed: ["audit.read"],
    })
    expect(diffPermissions({}, {})).toEqual({ added: [], removed: [] })
  })
})

describe("presets", () => {
  test("basic is the agent keys; full is everything", () => {
    expect(ACCESS_PRESETS.basic).toEqual({
      permissions: { agent: ["create"] },
    })
    expect(ACCESS_PRESETS.full.permissions).toEqual(ALL_PERMISSIONS)
  })

  test("presetOf recognises each preset by content", () => {
    expect(presetOf(ACCESS_PRESETS.basic)).toBe("basic")
    expect(presetOf(ACCESS_PRESETS.full)).toBe("full")
    expect(presetOf({ permissions: { audit: ["read"] } })).toBe("custom")
    // Básico with the agent keys turned off is no longer Básico.
    expect(presetOf({ permissions: {} })).toBe("custom")
  })

  test("action order and unknown keys do not matter", () => {
    expect(
      presetOf({
        permissions: {
          audit: ["read"],
          invitation: ["cancel", "create"],
          member: ["delete", "update"],
          organization: ["update"],
          project: ["archive", "update", "create"],
          task: ["merge", "delete"],
          agent: ["create"],
          // @ts-expect-error -- an unknown resource from an old client
          ac: ["read"],
        },
      })
    ).toBe("full")
  })
})

describe("task.merge", () => {
  test("is not in Básico and is part of full access", () => {
    expect(ACCESS_PRESETS.basic.permissions.task).toBeUndefined()
    expect(ACCESS_PRESETS.full.permissions.task).toContain("merge")
    expect(ALL_PERMISSIONS.task).toEqual(["delete", "merge"])
  })
})

describe("permission resources", () => {
  test("list every resource of the statement", () => {
    const listed: string[] = [...PERMISSION_RESOURCES]
    expect(listed).toEqual(Object.keys(statement))
  })
})

describe("permission catalog", () => {
  test("describes exactly the statement, action by action", () => {
    type Shape = { resource: string; actions: string[] }
    const described: Shape[] = PERMISSION_CATALOG.map((entry) => ({
      resource: entry.resource,
      actions: entry.actions.map((action) => action.action),
    }))
    const declared: Shape[] = Object.entries(statement).map(
      ([resource, actions]) => ({ resource, actions: [...actions] })
    )
    expect(described).toEqual(declared)
  })
})

describe("the workspace mark", () => {
  test("14 drawn shapes and 10 palettes, each key once", () => {
    expect(MARK_SHAPES).toHaveLength(14)
    expect(MARK_PALETTES).toHaveLength(10)
    expect(new Set(MARK_SHAPES).size).toBe(14)
    expect(new Set(MARK_PALETTES).size).toBe(10)
    expect(isMarkShape(DEFAULT_MARK_SHAPE)).toBe(true)
    expect(isMarkPalette(DEFAULT_MARK_PALETTE)).toBe(true)
  })

  test("defaultMarkFor is deterministic and always a known mark", () => {
    expect(defaultMarkFor("Família Silva")).toEqual(
      defaultMarkFor("Família Silva")
    )
    const seen = new Set<string>()
    for (const seed of [
      "",
      "a",
      "b",
      "Família Silva",
      "Oficina",
      "x".repeat(300),
    ]) {
      const mark = defaultMarkFor(seed)
      expect(isMarkShape(mark.shape)).toBe(true)
      expect(isMarkPalette(mark.palette)).toBe(true)
      seen.add(`${mark.shape}/${mark.palette}`)
    }
    // Different names do not all land on one mark.
    expect(seen.size).toBeGreaterThan(1)
  })

  test("rejects anything outside the lists", () => {
    expect(isMarkShape("espiral")).toBe(false)
    expect(isMarkShape(undefined)).toBe(false)
    expect(isMarkPalette("neon")).toBe(false)
    expect(markOf({ markShape: "elos", markPalette: "aco" })).toEqual({
      shape: "elos",
      palette: "aco",
    })
  })
})
