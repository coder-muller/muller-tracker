import { OWNER_ROLE } from "./shared"

export function hasOwnerRole(role: string): boolean {
  return role === OWNER_ROLE
}
