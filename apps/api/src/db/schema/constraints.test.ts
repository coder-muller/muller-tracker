import { describe, expect, test } from "bun:test"
import { getTableConfig } from "drizzle-orm/pg-core"

import { invitations, members, workspaces } from "./index"

const names = (table: Parameters<typeof getTableConfig>[0]) => {
  const config = getTableConfig(table)
  return {
    indexes: config.indexes.map((item) => item.config.name),
    checks: config.checks.map((item) => item.name),
  }
}

describe("hand-written constraints of the auth tables", () => {
  test("a regenerated auth.ts would silently drop the workspace slug and mark rules", () => {
    const { indexes, checks } = names(workspaces)
    expect(indexes).toContain("workspaces_slug_uidx")
    expect(checks).toEqual([
      "workspaces_mark_shape_known",
      "workspaces_mark_palette_known",
    ])
  })

  test("one membership per person and workspace survives the generator", () => {
    expect(names(members).indexes).toContain(
      "members_organizationId_userId_uidx"
    )
  })

  test("pending invitation uniqueness and the preset check survive the generator, next to the generated indexes", () => {
    const { indexes, checks } = names(invitations)
    expect(indexes).toContain("invitations_pending_organizationId_email_uidx")
    expect(indexes).toContain("invitations_lower_email_idx")
    expect(indexes).toContain("invitations_email_idx")
    expect(checks).toEqual(["invitations_access_preset_known"])
  })
})
