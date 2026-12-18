import { expect, test } from "bun:test"

import {
  REASON_PERMISSION,
  accessSummary,
  applyPreset,
  changeBlocker,
  customDetail,
  holdsFullAccess,
  outranks,
  presetKeyOf,
  withPermission,
  type Viewer,
} from "./member-access"

const owner: Viewer = {
  isOwner: true,
  seesAllProjects: true,
  permissions: applyPreset("full").permissions,
}

const manager: Viewer = {
  isOwner: false,
  seesAllProjects: true,
  permissions: {
    member: ["update"],
    invitation: ["create"],
    agent: ["create"],
  },
}

test("presets read back as themselves, anything else is custom", () => {
  expect(presetKeyOf(applyPreset("basic"))).toBe("basic")
  expect(presetKeyOf(applyPreset("full"))).toBe("full")

  const one = withPermission(applyPreset("basic"), "audit.read", true)
  expect(presetKeyOf(one)).toBe("custom")
  expect(presetKeyOf(withPermission(one, "audit.read", false))).toBe("basic")
})

test("the summary of a custom access names what is custom, once", () => {
  const access = withPermission(
    withPermission(applyPreset("basic"), "member.update", true),
    "audit.read",
    true
  )
  expect(customDetail(access)).toBe("3 permissões")
  expect(accessSummary(access)).toBe("Personalizado · 3 permissões")
  expect(accessSummary(applyPreset("full"))).toBe("Acesso total")
  expect(customDetail({ permissions: {} })).toBe("Sem permissões")
  expect(
    customDetail(withPermission(applyPreset("basic"), "audit.read", true))
  ).toBe("2 permissões")
})

test("the owner may change anything", () => {
  expect(
    changeBlocker(owner, applyPreset("basic"), applyPreset("full"))
  ).toBeNull()
})

test("a manager only grants and removes what they hold", () => {
  const basic = applyPreset("basic")
  expect(
    changeBlocker(
      manager,
      basic,
      withPermission(basic, "invitation.create", true)
    )
  ).toBeNull()
  expect(
    changeBlocker(manager, basic, withPermission(basic, "audit.read", true))
  ).toBe(REASON_PERMISSION)

  const full = applyPreset("full")
  // Removing what they lack is blocked too.
  expect(
    changeBlocker(manager, full, withPermission(full, "audit.read", false))
  ).toBe(REASON_PERMISSION)
  expect(changeBlocker(manager, full, basic)).toBe(REASON_PERMISSION)
  expect(changeBlocker(manager, basic, full)).toBe(REASON_PERMISSION)
})

test("removing needs at least the access of the person removed", () => {
  expect(outranks(owner, applyPreset("full"))).toBe(true)
  expect(outranks(manager, applyPreset("basic"))).toBe(true)
  expect(outranks(manager, applyPreset("full"))).toBe(false)
  expect(
    outranks(
      manager,
      withPermission(applyPreset("basic"), "member.update", true)
    )
  ).toBe(true)
})

test("only full access hands out the Acesso total preset", () => {
  expect(holdsFullAccess(owner)).toBe(true)
  expect(holdsFullAccess(manager)).toBe(false)
  expect(
    holdsFullAccess({
      isOwner: false,
      permissions: applyPreset("full").permissions,
    })
  ).toBe(true)
})
