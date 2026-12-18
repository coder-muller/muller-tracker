import type { AuthenticationResponseJSON } from "@simplewebauthn/browser"
import type {
  AccessPresetKey,
  MemberAccess,
  PermissionMap,
  WorkspaceMark as StoredMark,
} from "api/workspaces-shared"

export type WorkspaceSummary = {
  id: string
  name: string
  slug: string
  /** The uploaded picture; it wins over the mark. */
  logo: string | null
  mark: StoredMark
  createdAt: string
}

/** `GET /api/workspaces/current`. */
export type CurrentWorkspace = {
  workspace: WorkspaceSummary & {
    /** What the workspace calls its owner ("Dono" unless renamed). */
    ownerLabel: string
  }
  me: {
    memberId: string
    isOwner: boolean
    permissions: PermissionMap
    /** Nothing limits the projects they see. */
    seesAllProjects: boolean
  }
}

export type WorkspaceMember = {
  id: string
  userId: string
  name: string
  email: string
  image: string | null
  isOwner: boolean
  isMe: boolean
  createdAt: string
  /** Null for the owner, who holds everything. */
  access: MemberAccess | null
  /**
   * The projects they see. Null when I may not read it (or for the owner,
   * who sees every project).
   */
  projects: MemberProjects | null
}

export type MemberProjects = { allProjects: boolean; projectIds: string[] }

export type WorkspaceInvitation = {
  id: string
  email: string
  preset: AccessPresetKey
  inviterName: string
  expiresAt: string
  createdAt: string
}

/** `GET /api/workspaces/members`. */
export type WorkspaceMembers = {
  ownerLabel: string
  members: WorkspaceMember[]
  invitations: WorkspaceInvitation[]
}

export type InviteStatus =
  | "invited"
  | "already_member"
  | "already_invited"
  | "invalid"
  /** Valid and new, but the e-mail could not be sent: resend it later. */
  | "failed"

export type InviteResult = {
  email: string
  status: InviteStatus
  invitationId?: string | undefined
}

export type ConfirmationAction =
  | "delete-account"
  | "delete-workspace"
  | "transfer-ownership"
  | "add-passkey"
  | "delete-passkey"
  // Platform admin actions: the admin confirms, not the target.
  | "ban-user"
  | "revoke-user-sessions"
  | "remove-user"

/**
 * The same shape with type aliases instead of interfaces, so it is accepted
 * where the API's schema expects an object with free keys (an interface has
 * no implicit index signature).
 */
type PlainJSON<T> = T extends object ? { [K in keyof T]: PlainJSON<T[K]> } : T

/** What proves it is me on a destructive action: the e-mailed code or a passkey. */
export type ConfirmationProof =
  | { code: string }
  | { passkey: PlainJSON<AuthenticationResponseJSON> }

export type OwnedWorkspace = {
  id: string
  name: string
  logo: string | null
  mark: StoredMark
  memberCount: number
  /** Members who could take over, if any. */
  candidates: {
    memberId: string
    name: string
    email: string
    image: string | null
  }[]
}

export type AccountDeletionStep =
  | { workspaceId: string; action: "transfer"; memberId: string }
  | { workspaceId: string; action: "delete" }

/** What happens to the previous owner: stays with full access, or leaves. */
export type TransferAfter = { type: "full" } | { type: "leave" }

/** An invitation addressed to me: `GET /api/account/invitations`. */
export type MyInvitation = {
  id: string
  workspace: {
    id: string
    name: string
    logo: string | null
    mark: StoredMark
  }
  /** The access the invitation grants. */
  preset: AccessPresetKey
  inviterName: string
  expiresAt: string
}

/** `GET /api/invitations/:id` (public). */
export type InvitationPreview = {
  status:
    | "pending"
    | "expired"
    | "canceled"
    | "accepted"
    | "rejected"
    | "not_found"
  workspace?:
    | { name: string; logo: string | null; mark: StoredMark }
    | undefined
  inviterName?: string | undefined
  preset?: AccessPresetKey | undefined
  /** `g•••@gmail.com`: never reveals whether an account exists. */
  emailHint?: string | undefined
  expiresAt?: string | undefined
  /** Null when signed out; otherwise whether the session e-mail matches. */
  forMe: boolean | null
}
