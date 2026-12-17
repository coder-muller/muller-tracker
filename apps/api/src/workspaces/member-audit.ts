import { PERMISSION_RESOURCES, type MemberAccess } from "./shared"

/**
 * A member's access with what it takes to recreate it: permissions (catalog
 * order, actions sorted). Two reads of one access compare equal, so
 * `snapshotDelta` only keeps what actually changed.
 */
export function accessSnapshot(access: MemberAccess) {
  const permissions: Record<string, string[]> = {}
  for (const resource of PERMISSION_RESOURCES) {
    const actions = access.permissions[resource] ?? []
    if (actions.length > 0) {
      permissions[resource] = actions.toSorted((a, b) => a.localeCompare(b))
    }
  }
  return { permissions }
}
