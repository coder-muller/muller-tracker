import {
  ACCESS_PRESETS,
  ALL_PERMISSIONS,
  PERMISSION_CATALOG,
  PERMISSION_RESOURCES,
  canGrant,
  diffPermissions,
  permissionEntries,
  presetOf,
  sanitizePermissions,
  statement,
  type AccessPresetKey,
  type MemberAccess,
  type PermissionMap,
  type PermissionResource,
} from "api/workspaces-shared"

/**
 * Pure rules of the member access screen: how an access reads (preset,
 * summary), how a change is built, and when the viewer may make it. The
 * server enforces the same rules (`planMemberAccess`); these mirror them so a
 * control can be disabled, with a reason, before it is tried.
 */

export type Preset = AccessPresetKey | "custom"

/** What the viewer holds: their own row of `GET /api/workspaces/current`. */
export type Viewer = {
  isOwner: boolean
  permissions: PermissionMap
  /** Nothing limits the projects they see: only then they manage others' project access. */
  seesAllProjects: boolean
}

export const PRESET_LABEL: Record<Preset, string> = {
  basic: "Básico",
  full: "Acesso total",
  custom: "Personalizado",
}

export const PRESET_HINT: Record<AccessPresetKey, string> = {
  basic: "Só pode criar chaves de agente. Não muda nada do workspace.",
  full: "Pode tudo, menos excluir o workspace ou transferi-lo.",
}

export const REASON_PERMISSION =
  "Você não tem essa permissão, então não pode mudá-la."
export const REASON_OUTRANKED = "Essa pessoa tem mais acesso do que você."

// ------------------------------------------------------------ permissions

type PermissionItem = {
  /** "resource.action", the key of one switch. */
  key: string
  resource: PermissionResource
  action: string
  label: string
  description: string
}

export type PermissionGroup = {
  id: string
  label: string
  items: PermissionItem[]
}

/** How the catalog's resources are grouped on screen. */
const GROUP_LAYOUT: readonly {
  id: string
  label: string
  resources: readonly PermissionResource[]
}[] = [
  { id: "workspace", label: "Workspace", resources: ["organization", "audit"] },
  { id: "people", label: "Pessoas", resources: ["invitation", "member"] },
]

function itemsOf(resource: PermissionResource): PermissionItem[] {
  const entry = PERMISSION_CATALOG.find((item) => item.resource === resource)
  return (entry?.actions ?? []).map((action) => ({
    key: `${resource}.${action.action}`,
    resource,
    action: action.action,
    label: action.label,
    description: action.description,
  }))
}

function buildGroups(): PermissionGroup[] {
  const placed = new Set<PermissionResource>(
    GROUP_LAYOUT.flatMap((group) => group.resources)
  )
  const groups = GROUP_LAYOUT.map((group) => ({
    id: group.id,
    label: group.label,
    items: group.resources.flatMap(itemsOf),
  }))
  // A resource added to the catalog later still shows up.
  const rest = PERMISSION_RESOURCES.filter(
    (resource) => !placed.has(resource)
  ).flatMap(itemsOf)
  if (rest.length > 0)
    groups.push({ id: "other", label: "Outras", items: rest })
  return groups.filter((group) => group.items.length > 0)
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = buildGroups()

/** Whether `permissions` holds "resource.action". */
export function holds(permissions: PermissionMap, key: string): boolean {
  return permissionEntries(permissions).includes(key)
}

function splitKey(key: string): [string, string] {
  const [resource = "", action = ""] = key.split(".")
  return [resource, action]
}

function permissionCount(access: MemberAccess): number {
  return permissionEntries(sanitizePermissions(access.permissions)).length
}

// ----------------------------------------------------------------- reading

/** Which preset the access equals; anything else is "custom". */
export function presetKeyOf(access: MemberAccess): Preset {
  return presetOf(access)
}

/** "3 permissões": what makes a custom access custom. */
export function customDetail(access: MemberAccess): string {
  const count = permissionCount(access)
  return count === 0
    ? "Sem permissões"
    : `${count} ${count === 1 ? "permissão" : "permissões"}`
}

/** What a list row says: "Básico", "Acesso total" or "Personalizado · 3 permissões". */
export function accessSummary(access: MemberAccess): string {
  const preset = presetKeyOf(access)
  if (preset !== "custom") return PRESET_LABEL[preset]
  return `${PRESET_LABEL.custom} · ${customDetail(access)}`
}

// ---------------------------------------------------------------- changing

/** The access a preset stands for. */
export function applyPreset(key: AccessPresetKey): MemberAccess {
  return { permissions: sanitizePermissions(ACCESS_PRESETS[key].permissions) }
}

/** Turns one permission on or off. */
export function withPermission(
  access: MemberAccess,
  key: string,
  on: boolean
): MemberAccess {
  const [resource, action] = splitKey(key)
  const raw: Record<string, string[]> = {}
  for (const name of PERMISSION_RESOURCES) {
    const actions: readonly string[] = statement[name]
    raw[name] = actions.filter((item) =>
      name === resource && item === action
        ? on
        : holds(access.permissions, `${name}.${item}`)
    )
  }
  return { permissions: sanitizePermissions(raw) }
}

// ---------------------------------------------------------------- the rule

/**
 * Why the viewer may not turn `before` into `after`, or null when they may.
 * The same rule the server applies: only permissions the viewer holds can be
 * granted or removed.
 */
export function changeBlocker(
  viewer: Viewer,
  before: MemberAccess,
  after: MemberAccess
): string | null {
  if (viewer.isOwner) return null

  const { added, removed } = diffPermissions(
    sanitizePermissions(before.permissions),
    sanitizePermissions(after.permissions)
  )
  const touched: Record<string, string[]> = {}
  for (const entry of [...added, ...removed]) {
    const [resource, action] = splitKey(entry)
    touched[resource] = [...(touched[resource] ?? []), action]
  }
  return canGrant(viewer.permissions, sanitizePermissions(touched))
    ? null
    : REASON_PERMISSION
}

/** Whether the viewer holds every permission. */
export function holdsFullAccess(viewer: Viewer): boolean {
  if (viewer.isOwner) return true
  return canGrant(viewer.permissions, ALL_PERMISSIONS)
}

/**
 * Whether the viewer holds at least what `target` does, so they may touch
 * (remove) them: nothing the target has is above the viewer.
 */
export function outranks(viewer: Viewer, target: MemberAccess): boolean {
  if (viewer.isOwner) return true
  return canGrant(viewer.permissions, sanitizePermissions(target.permissions))
}

// ------------------------------------------------------------ project access

/** What a list row says of the projects a member sees. */
export function projectsSummary(
  projects: { allProjects: boolean; projectIds: readonly string[] },
  total: number | null
): string {
  if (projects.allProjects) return "Todos os projetos"
  const count = projects.projectIds.length
  if (total === null) return count === 1 ? "1 projeto" : `${count} projetos`
  // Projects archived since may still be listed: never more than the total.
  const shown = Math.min(count, total)
  return `${shown} de ${total} ${total === 1 ? "projeto" : "projetos"}`
}
