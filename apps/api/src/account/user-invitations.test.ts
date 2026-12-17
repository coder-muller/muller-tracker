import { describe, expect, test } from "bun:test"

import { mapUserInvitations, type UserInvitationRow } from "./user-invitations"

function row(overrides: Partial<UserInvitationRow>): UserInvitationRow {
  return {
    id: "inv-1",
    accessPreset: "basic",
    expiresAt: new Date("2026-12-09T12:00:00Z"),
    workspaceId: "workspace-1",
    workspaceName: "Estúdio Aurora",
    workspaceLogo: "https://logo.example/a.svg",
    workspaceMarkShape: "anel",
    workspaceMarkPalette: "espectro",
    inviterName: "Ana",
    ...overrides,
  }
}

describe("mapUserInvitations", () => {
  test("shapes the contract: id, workspace, preset, inviterName, expiresAt", () => {
    expect(mapUserInvitations([row({})])).toEqual([
      {
        id: "inv-1",
        workspace: {
          id: "workspace-1",
          name: "Estúdio Aurora",
          logo: "https://logo.example/a.svg",
          mark: { shape: "anel", palette: "espectro" },
        },
        preset: "basic",
        inviterName: "Ana",
        expiresAt: new Date("2026-12-09T12:00:00Z"),
      },
    ])
  })

  test("carries full access and reads anything unknown as basic", () => {
    const result = mapUserInvitations([
      row({ id: "a", accessPreset: "full" }),
      row({ id: "b", accessPreset: "weird" }),
    ])
    expect(result.map((item) => item.preset)).toEqual(["full", "basic"])
  })

  test("lists the invitation closest to expiring first", () => {
    const result = mapUserInvitations([
      row({ id: "late", expiresAt: new Date("2026-12-09T12:00:00Z") }),
      row({ id: "soon", expiresAt: new Date("2026-12-03T12:00:00Z") }),
    ])
    expect(result.map((item) => item.id)).toEqual(["soon", "late"])
  })
})
