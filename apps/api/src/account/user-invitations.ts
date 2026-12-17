import {
  markOf,
  presetOrBasic,
  type MarkPalette,
  type MarkShape,
} from "../workspaces/shared"

export type UserInvitationRow = {
  id: string
  accessPreset: string
  expiresAt: Date
  workspaceId: string
  workspaceName: string
  workspaceLogo: string | null
  workspaceMarkShape: MarkShape
  workspaceMarkPalette: MarkPalette
  inviterName: string
}

/**
 * The invitation inbox as the web renders it: the access the invitation gives
 * ("basic" or "full"), the workspace's name and logo, and soonest-to-expire first.
 */
export function mapUserInvitations(rows: readonly UserInvitationRow[]) {
  return rows
    .toSorted((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
    .map((row) => ({
      id: row.id,
      workspace: {
        id: row.workspaceId,
        name: row.workspaceName,
        logo: row.workspaceLogo,
        mark: markOf({
          markShape: row.workspaceMarkShape,
          markPalette: row.workspaceMarkPalette,
        }),
      },
      preset: presetOrBasic(row.accessPreset),
      inviterName: row.inviterName,
      expiresAt: row.expiresAt,
    }))
}
