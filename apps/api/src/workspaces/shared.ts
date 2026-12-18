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
  // Projects group tasks; any member works inside them, but creating,
  // renaming and archiving them needs project access.
  project: ["create", "update", "archive"],
  // Every member creates, edits, reviews and comments on tasks; removing one
  // for good and merging its pull request on GitHub need access.
  task: ["delete", "merge"],
  // Agent keys: connecting an AI agent to the workspace. A key works only
  // while its owner holds this, and sees what its owner sees.
  agent: ["create"],
} as const

export type PermissionResource = keyof typeof statement

/** The resources in catalog order (a test keeps it in step with `statement`). */
export const PERMISSION_RESOURCES = [
  "organization",
  "member",
  "invitation",
  "audit",
  "project",
  "task",
  "agent",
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
  project: [...statement.project],
  task: [...statement.task],
  agent: [...statement.agent],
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
  {
    resource: "project",
    label: "Projetos",
    actions: [
      {
        action: "create",
        label: "Criar projetos",
        description: "Criar novos projetos para organizar as tarefas.",
      },
      {
        action: "update",
        label: "Editar projetos",
        description: "Alterar o nome, o logo e a marca de um projeto.",
      },
      {
        action: "archive",
        label: "Arquivar projetos",
        description: "Arquivar projetos que não estão mais em uso.",
      },
    ],
  },
  {
    resource: "task",
    label: "Tarefas",
    actions: [
      {
        action: "delete",
        label: "Excluir tarefas",
        description:
          "Apagar uma tarefa e todo o seu histórico. Criar, editar, comentar e revisar tarefas não precisa de acesso.",
      },
      {
        action: "merge",
        label: "Fazer merge",
        description:
          "Fazer o merge do pull request da tarefa no GitHub, com a conta GitHub da própria pessoa, e concluir a tarefa.",
      },
    ],
  },
  {
    resource: "agent",
    label: "Agentes",
    actions: [
      {
        action: "create",
        label: "Criar chaves de agente",
        description:
          "Conectar agentes de IA ao workspace com chaves próprias. Se for desligado, as chaves que a pessoa já criou deixam de funcionar. Uma chave vê só os projetos que a pessoa vê.",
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

/**
 * Básico: what everyone starts with (agent keys). Acesso total: every
 * permission. A member with no stored access reads as Básico.
 */
export const ACCESS_PRESETS: Readonly<Record<AccessPresetKey, MemberAccess>> = {
  basic: { permissions: { agent: ["create"] } },
  full: { permissions: ALL_PERMISSIONS },
}

export type AccessPresetLabel = AccessPresetKey | "custom"

function isSameEntries(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((entry) => b.includes(entry))
}

/** Which preset an access equals, or "custom". Permissions compare by content. */
export function presetOf(access: MemberAccess): AccessPresetLabel {
  const held = permissionEntries(sanitizePermissions(access.permissions))
  if (
    isSameEntries(held, permissionEntries(ACCESS_PRESETS.basic.permissions))
  ) {
    return "basic"
  }
  return held.length === permissionEntries(ALL_PERMISSIONS).length
    ? "full"
    : "custom"
}

/**
 * How a workspace's mark (the logo it gets without an uploaded picture) is
 * drawn: one shape in one palette. Only the two keys are stored; the web owns
 * the drawing. An uploaded logo, when there is one, wins over the mark.
 */
export const MARK_SHAPES = [
  "grade",
  "anel",
  "petalas",
  "barras",
  "orbita",
  "inicial",
  "porca",
  "engrenagem",
  "helice",
  "medidor",
  "faixas",
  "degraus",
  "losango",
  "elos",
] as const
export type MarkShape = (typeof MARK_SHAPES)[number]

export const MARK_PALETTES = [
  "espectro",
  "brasa",
  "coral",
  "ametista",
  "oceano",
  "petroleo",
  "mata",
  "cobre",
  "aco",
  "grafite",
] as const
export type MarkPalette = (typeof MARK_PALETTES)[number]

export const DEFAULT_MARK_SHAPE: MarkShape = "anel"
export const DEFAULT_MARK_PALETTE: MarkPalette = "espectro"

export type WorkspaceMark = { shape: MarkShape; palette: MarkPalette }

export function isMarkShape(value: unknown): value is MarkShape {
  return MARK_SHAPES.some((shape) => shape === value)
}

export function isMarkPalette(value: unknown): value is MarkPalette {
  return MARK_PALETTES.some((palette) => palette === value)
}

/** FNV-1a: small, stable across runtimes, and plenty for picking from a list. */
function hashOf(seed: string) {
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

/**
 * The mark a workspace gets when none was chosen: always the same for the
 * same seed (its name), so creating without a mark is repeatable.
 */
export function defaultMarkFor(seed: string): WorkspaceMark {
  const hash = hashOf(seed)
  return {
    shape: MARK_SHAPES[hash % MARK_SHAPES.length] ?? DEFAULT_MARK_SHAPE,
    palette:
      MARK_PALETTES[
        Math.floor(hash / MARK_SHAPES.length) % MARK_PALETTES.length
      ] ?? DEFAULT_MARK_PALETTE,
  }
}

/** The two stored keys of a row, as the mark every wire shape carries. */
export function markOf(row: {
  markShape: MarkShape
  markPalette: MarkPalette
}): WorkspaceMark {
  return { shape: row.markShape, palette: row.markPalette }
}

/** The shape an update body carries, if it is one (checked before this runs). */
export function sentMarkShape(fields: object): MarkShape | undefined {
  const value: unknown = Reflect.get(fields, "markShape")
  return isMarkShape(value) ? value : undefined
}

/** The palette an update body carries, if it is one. */
export function sentMarkPalette(fields: object): MarkPalette | undefined {
  const value: unknown = Reflect.get(fields, "markPalette")
  return isMarkPalette(value) ? value : undefined
}
