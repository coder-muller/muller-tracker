import { createAccessControl } from "better-auth/plugins/access"

/**
 * Shared by the API and the web (`api/workspaces-shared`): the server enforces
 * these rules and the client mirrors them, so this file must never import
 * anything server-only.
 */

/**
 * Everything a member can be allowed to do in a workspace. Each member holds a
 * subset of these actions (see `member_access`); a feature that needs a new
 * permission adds it here and to `PERMISSION_CATALOG`.
 */
export const statement = {
  // Deleting a workspace is owner-only by design (the owner role holds it
  // implicitly through the route), so it is not a grantable permission.
  organization: ["update"],
  member: ["update", "delete"],
  invitation: ["create", "cancel"],
  // The workspace's audit log: what was created, changed and deleted, and by whom.
  audit: ["read"],
} as const

export type PermissionResource = keyof typeof statement

/** The resources in catalog order (a test keeps it in step with `statement`). */
export const PERMISSION_RESOURCES = [
  "organization",
  "member",
  "invitation",
  "audit",
] as const satisfies readonly PermissionResource[]

export type PermissionAction<
  R extends PermissionResource = PermissionResource,
> = (typeof statement)[R][number]

/** A member's permissions: for each resource, the actions it allows. */
export type PermissionMap = {
  [R in PermissionResource]?: PermissionAction<R>[]
}

export const ac = createAccessControl(statement)

/** Every action of the catalog: the owner's permissions. */
export const ALL_PERMISSIONS: PermissionMap = {
  organization: [...statement.organization],
  member: [...statement.member],
  invitation: [...statement.invitation],
  audit: [...statement.audit],
}

/**
 * The only position fixed in code is the owner (`members.role`). Every other
 * member has the role key "member"; what they can do lives in `member_access`.
 */
export const owner = ac.newRole(ALL_PERMISSIONS)

export const OWNER_ROLE = "owner"
export const MEMBER_ROLE = "member"
export const OWNER_ROLE_LABEL = "Dono"

/**
 * What better-auth itself lets a "member" do. The only better-auth routes a
 * browser can still reach that ask for a permission are the workspace update (its
 * gate is `beforeUpdateOrganization`, which checks the member's own access) and
 * the invitation ones, which are closed to browsers and only called by our
 * routes after their own privilege checks.
 */
export const memberRole = ac.newRole({
  organization: ["update"],
  invitation: ["create", "cancel"],
})

export type PermissionCatalogEntry = {
  resource: PermissionResource
  label: string
  actions: { action: string; label: string; description: string }[]
}

/** pt-BR copy for the permission picker. */
export const PERMISSION_CATALOG: readonly PermissionCatalogEntry[] = [
  {
    resource: "organization",
    label: "Workspace",
    actions: [
      {
        action: "update",
        label: "Editar o workspace",
        description: "Alterar o nome e o logo do workspace.",
      },
    ],
  },
  {
    resource: "member",
    label: "Membros",
    actions: [
      {
        action: "update",
        label: "Alterar o acesso de membros",
        description: "Mudar o que outras pessoas podem fazer no workspace.",
      },
      {
        action: "delete",
        label: "Remover membros",
        description: "Tirar membros do workspace.",
      },
    ],
  },
  {
    resource: "invitation",
    label: "Convites",
    actions: [
      {
        action: "create",
        label: "Convidar pessoas",
        description: "Enviar convites para entrar no workspace.",
      },
      {
        action: "cancel",
        label: "Cancelar convites",
        description: "Cancelar convites que ainda estão pendentes.",
      },
    ],
  },
  {
    resource: "audit",
    label: "Auditoria",
    actions: [
      {
        action: "read",
        label: "Ver auditoria",
        description:
          "Ver o registro de tudo que foi criado, alterado e excluído no workspace.",
      },
    ],
  },
]

export const INVITATION_EXPIRES_IN_DAYS = 7
export const MAX_INVITE_EMAILS = 20
export const CONFIRMATION_CODE_LENGTH = 6

/** The label of the owner position, which only the owner can rename. */
export const OWNER_LABEL_MIN = 2
export const OWNER_LABEL_MAX = 40

/**
 * Whether `actor` may hand out `target`: it asks for nothing the actor lacks.
 * The owner is checked by callers before this (it holds everything anyway).
 */
export function canGrant(actor: PermissionMap, target: PermissionMap): boolean {
  // Looked up by name so an unknown resource in `target` simply finds nothing.
  const held: Record<string, readonly string[] | undefined> = actor
  return Object.entries(target).every(([resource, actions]) =>
    (actions ?? []).every((action) => held[resource]?.includes(action) === true)
  )
}

/** Permissions as "resource.action" entries, the way the audit log lists them. */
export function permissionEntries(permissions: PermissionMap): string[] {
  return PERMISSION_RESOURCES.flatMap((resource) =>
    (permissions[resource] ?? []).map((action) => `${resource}.${action}`)
  )
}

/**
 * Keeps only resources and actions the catalog knows, in catalog order, so a
 * stored value (or a request body) can never carry something unknown and a
 * stale client can still save after the catalog changes.
 */
export function sanitizePermissions(input: unknown): PermissionMap {
  if (!input || typeof input !== "object") return {}

  const result: Record<string, string[]> = {}
  for (const resource of PERMISSION_RESOURCES) {
    const stored: unknown = Reflect.get(input, resource)
    if (!Array.isArray(stored)) continue

    const allowed = statement[resource].filter((action) =>
      stored.includes(action)
    )
    if (allowed.length > 0) result[resource] = [...allowed]
  }
  return result
}

/** What changed between two permission sets, as "resource.action" entries. */
export function diffPermissions(before: PermissionMap, after: PermissionMap) {
  const was = permissionEntries(before)
  const now = permissionEntries(after)
  return {
    added: now.filter((entry) => !was.includes(entry)),
    removed: was.filter((entry) => !now.includes(entry)),
  }
}

/** Everything one member may do in a workspace. */
export type MemberAccess = {
  permissions: PermissionMap
}

/**
 * The shortcuts the access editor offers (and invitations carry). They are
 * never stored: saving applies their values, and a member whose access
 * matches one reads as it (`presetOf`).
 */
export const ACCESS_PRESET_KEYS = ["basic", "full"] as const
export type AccessPresetKey = (typeof ACCESS_PRESET_KEYS)[number]

export function isAccessPreset(value: unknown): value is AccessPresetKey {
  return ACCESS_PRESET_KEYS.some((key) => key === value)
}

/** The preset a stored or untrusted value names; anything else is "basic". */
export function presetOrBasic(value: unknown): AccessPresetKey {
  return isAccessPreset(value) ? value : "basic"
}

/** Básico: no permissions. Acesso total: every permission. */
export const ACCESS_PRESETS: Readonly<Record<AccessPresetKey, MemberAccess>> = {
  basic: { permissions: {} },
  full: { permissions: ALL_PERMISSIONS },
}

export type AccessPresetLabel = AccessPresetKey | "custom"

/** Which preset an access equals, or "custom". Permissions compare by content. */
export function presetOf(access: MemberAccess): AccessPresetLabel {
  const held = permissionEntries(sanitizePermissions(access.permissions))
  if (held.length === 0) return "basic"
  return held.length === permissionEntries(ALL_PERMISSIONS).length
    ? "full"
    : "custom"
}

/**
 * Workspace logos: DiceBear "slice" on a near-black tile with neon slices. Only
 * the seed varies, so every workspace gets its own mark in one shared style.
 */
const WORKSPACE_LOGO_BASE =
  "https://api.dicebear.com/11.x/slice/svg?backgroundColor=0f0f12&bodyColor=ff2e88,00e5ff,7cff00,ffe600,ff6a00,b400ff"

export function workspaceLogoUrl(seed: string): string {
  return `${WORKSPACE_LOGO_BASE}&seed=${encodeURIComponent(seed)}`
}

/** What `randomLogoSeed` produces; the only seeds the server accepts. */
export const WORKSPACE_LOGO_SEED_PATTERN = /^[0-9a-z]{8}$/

/** A short random seed, like DiceBear's own examples (e.g. "fulvs24d"). */
export function randomLogoSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join("")
}
