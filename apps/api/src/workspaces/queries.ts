import { and, eq, gt } from "drizzle-orm"

import { getDb } from "../db"
import { invitations, members } from "../db/schema"

export async function findWorkspaceMember(
  organizationId: string,
  memberId: string
) {
  const [member] = await getDb()
    .select({ id: members.id, userId: members.userId, role: members.role })
    .from(members)
    .where(
      and(eq(members.organizationId, organizationId), eq(members.id, memberId))
    )
    .limit(1)
  return member
}

/** A pending invitation of the workspace; `includeExpired` is for cancelling. */
export async function findPendingInvitation(
  organizationId: string,
  invitationId: string,
  { includeExpired = false }: { includeExpired?: boolean } = {}
) {
  const [invitation] = await getDb()
    .select({
      id: invitations.id,
      email: invitations.email,
      accessPreset: invitations.accessPreset,
      status: invitations.status,
      expiresAt: invitations.expiresAt,
      createdAt: invitations.createdAt,
      inviterId: invitations.inviterId,
    })
    .from(invitations)
    .where(
      and(
        eq(invitations.organizationId, organizationId),
        eq(invitations.id, invitationId),
        eq(invitations.status, "pending"),
        includeExpired ? undefined : gt(invitations.expiresAt, new Date())
      )
    )
    .limit(1)
  return invitation
}
