import { maskEmail } from "./invitations"
import { canGrant, type PermissionMap } from "./shared"

/** Whoever manages people (members or invitations) needs the real addresses. */
const MANAGING = [
  { member: ["update"] },
  { member: ["delete"] },
  { invitation: ["create"] },
  { invitation: ["cancel"] },
] satisfies PermissionMap[]

export function canSeeMemberEmails(permissions: PermissionMap) {
  return MANAGING.some((request) => canGrant(permissions, request))
}

/** The address as the viewer may read it; their own is never masked. */
export function visibleEmail(
  email: string,
  options: { reveal: boolean; own?: boolean }
) {
  return options.reveal || options.own ? email : maskEmail(email)
}
