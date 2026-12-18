import { and, desc, eq, sql, type SQLWrapper } from "drizzle-orm"

import { recordAudit } from "../audit/record"
import type { AuditChange } from "../audit/shared"
import { auth } from "../auth/server"
import { getDb } from "../db"
import { apikeys, members, users } from "../db/schema"
import { ApiError } from "../http/errors"
import { resolveMemberContext } from "../workspaces/context"
import type { ProjectScope } from "../workspaces/project-scope"
import { canGrant } from "../workspaces/shared"
import {
  AGENT_KEY_NAME_MAX,
  AGENT_KEY_NAME_MIN,
  AGENT_KEYS_MAX,
  defaultAgentAvatar,
  isAgentAvatar,
  parseClientInfo,
  type AgentAvatar,
  type AgentClient,
  type CreatedAgentKey,
  type WireAgentKey,
} from "./shared"

/** The workspace a key is bound to, read from its metadata. */
const keyWorkspace = sql<
  string | null
>`(${apikeys.metadata}::jsonb) ->> 'workspaceId'`

/** A timestamp without time zone, written in UTC, as an ISO string. */
const utcIso = (column: SQLWrapper) =>
  sql<string>`to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

const keyColumns = {
  id: apikeys.id,
  name: apikeys.name,
  start: apikeys.start,
  referenceId: apikeys.referenceId,
  metadata: apikeys.metadata,
  createdAt: utcIso(apikeys.createdAt),
  lastUsedAt: utcIso(apikeys.lastRequest),
}

type KeyRow = {
  id: string
  name: string | null
  start: string | null
  referenceId: string
  metadata: string | null
  createdAt: string
  lastUsedAt: string | null
}

type LastClient = AgentClient & { seenAt: string }

/** What a key keeps in its metadata besides its workspace. */
type KeyMetadata = {
  workspaceId?: string
  avatar?: AgentAvatar
  lastClient?: LastClient
}

/** The metadata of a key (the plugin hands it over parsed, the table as text). */
function readMetadata(raw: unknown): KeyMetadata {
  let value: unknown = raw
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw)
    } catch {
      return {}
    }
  }
  if (!value || typeof value !== "object") return {}
  const workspaceId: unknown = Reflect.get(value, "workspaceId")
  const avatar: unknown = Reflect.get(value, "avatar")
  const seen: unknown = Reflect.get(value, "lastClient")
  const client = parseClientInfo(seen)
  // The plugin revives ISO strings in the metadata it hands over as Dates.
  const stamp: unknown =
    seen && typeof seen === "object" ? Reflect.get(seen, "seenAt") : undefined
  const seenAt =
    stamp instanceof Date
      ? stamp.toISOString()
      : typeof stamp === "string"
        ? stamp
        : undefined
  return {
    ...(typeof workspaceId === "string" ? { workspaceId } : {}),
    ...(isAgentAvatar(avatar) ? { avatar } : {}),
    ...(client && seenAt !== undefined
      ? { lastClient: { ...client, seenAt } }
      : {}),
  }
}

function toWire(
  row: KeyRow,
  viewerId: string,
  ownerName: string
): WireAgentKey {
  const metadata = readMetadata(row.metadata)
  const name = row.name ?? "Agente"
  return {
    id: row.id,
    name,
    avatar: metadata.avatar ?? defaultAgentAvatar(name),
    start: row.start,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    lastClient: metadata.lastClient ?? null,
    mine: row.referenceId === viewerId,
    ownerName,
  }
}

/**
 * The keys bound to a workspace whose owners still belong to it (someone who
 * left no longer has working keys, so none are listed), newest first.
 */
export async function listAgentKeys(
  workspaceId: string,
  viewerId: string
): Promise<WireAgentKey[]> {
  const rows = await getDb()
    .select({ ...keyColumns, ownerName: users.name })
    .from(apikeys)
    .innerJoin(users, eq(users.id, apikeys.referenceId))
    .innerJoin(
      members,
      and(
        eq(members.userId, apikeys.referenceId),
        eq(members.organizationId, workspaceId)
      )
    )
    .where(sql`${keyWorkspace} = ${workspaceId}`)
    .orderBy(desc(apikeys.createdAt))
  return rows.map((row) => toWire(row, viewerId, row.ownerName))
}

function checkName(raw: string) {
  const name = raw.trim()
  if (name.length < AGENT_KEY_NAME_MIN || name.length > AGENT_KEY_NAME_MAX) {
    throw new ApiError(
      400,
      "INVALID_INPUT",
      `name: needs ${AGENT_KEY_NAME_MIN} to ${AGENT_KEY_NAME_MAX} characters`
    )
  }
  return name
}

/** Makes a key for the person, bound to the workspace; the plain key is returned once. */
export async function createAgentKey(input: {
  workspaceId: string
  user: { id: string; name: string }
  name: string
  avatar?: AgentAvatar | undefined
}): Promise<CreatedAgentKey> {
  const name = checkName(input.name)
  const avatar = input.avatar ?? defaultAgentAvatar(name)

  const [counted] = await getDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(apikeys)
    .where(
      and(
        eq(apikeys.referenceId, input.user.id),
        sql`${keyWorkspace} = ${input.workspaceId}`
      )
    )
  if ((counted?.count ?? 0) >= AGENT_KEYS_MAX) {
    throw new ApiError(
      400,
      "TOO_MANY_KEYS",
      `Up to ${AGENT_KEYS_MAX} agent keys per person in a workspace: revoke one first`
    )
  }

  const created = await auth.api.createApiKey({
    body: {
      name,
      userId: input.user.id,
      metadata: { workspaceId: input.workspaceId, avatar },
    },
  })
  try {
    await recordAudit(getDb(), {
      organizationId: input.workspaceId,
      actor: input.user,
      action: "agent.create",
      target: { id: created.id, label: name },
      // Never the key: only enough to recognise it.
      details: { note: created.start ?? undefined },
    })
  } catch (error) {
    // A key that cannot be audited must not exist.
    await getDb().delete(apikeys).where(eq(apikeys.id, created.id))
    throw error
  }
  return {
    id: created.id,
    name,
    avatar,
    start: created.start,
    createdAt: new Date(created.createdAt).toISOString(),
    lastUsedAt: null,
    lastClient: null,
    mine: true,
    ownerName: input.user.name,
    key: created.key,
  }
}

/**
 * Renames a key and/or changes how it looks. Only the person who made it can.
 * Past history keeps the name and look it was written with; a claim the key
 * holds picks the new ones up with its next signal.
 */
export async function updateAgentKey(input: {
  workspaceId: string
  keyId: string
  actor: { id: string; name: string }
  name?: string | undefined
  avatar?: AgentAvatar | undefined
}): Promise<WireAgentKey> {
  const nextName = input.name === undefined ? undefined : checkName(input.name)
  await getDb().transaction(async (tx) => {
    const [key] = await tx
      .select(keyColumns)
      .from(apikeys)
      .where(
        and(
          eq(apikeys.id, input.keyId),
          sql`${keyWorkspace} = ${input.workspaceId}`
        )
      )
      .for("update")
    if (!key) throw new ApiError(404, "NOT_FOUND", "Key not found")
    if (key.referenceId !== input.actor.id) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only the person who made a key can change it"
      )
    }

    const current = key.name ?? "Agente"
    const before =
      readMetadata(key.metadata).avatar ?? defaultAgentAvatar(current)
    const changes: AuditChange[] = []
    if (nextName !== undefined && nextName !== current) {
      changes.push({ field: "name", from: current, to: nextName })
    }
    if (
      input.avatar &&
      (input.avatar.palette !== before.palette ||
        input.avatar.icon !== before.icon)
    ) {
      changes.push({ field: "avatar", from: before, to: input.avatar })
    }
    if (changes.length === 0) return

    // The metadata is merged in SQL, so a client noted by a call at the same
    // moment is not overwritten by a stale copy.
    await tx
      .update(apikeys)
      .set({
        ...(nextName === undefined ? {} : { name: nextName }),
        ...(input.avatar
          ? {
              metadata: sql`(coalesce(${apikeys.metadata}::jsonb, '{}'::jsonb) || ${JSON.stringify({ avatar: input.avatar })}::jsonb)::text`,
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(apikeys.id, input.keyId))
    await recordAudit(tx, {
      organizationId: input.workspaceId,
      actor: input.actor,
      action: "agent.update",
      target: { id: input.keyId, label: nextName ?? current },
      details: { changes },
    })
  })

  const keys = await listAgentKeys(input.workspaceId, input.actor.id)
  const found = keys.find((key) => key.id === input.keyId)
  if (!found) throw new ApiError(404, "NOT_FOUND", "Key not found")
  return found
}

/**
 * Revokes a key at once: the plugin reads keys from this table on every call,
 * so deleting the row is what ends it. The person who made it can; so can the
 * workspace owner.
 */
export async function revokeAgentKey(input: {
  workspaceId: string
  keyId: string
  actor: { id: string; name: string }
  isWorkspaceOwner: boolean
}) {
  await getDb().transaction(async (tx) => {
    const [key] = await tx
      .select(keyColumns)
      .from(apikeys)
      .where(
        and(
          eq(apikeys.id, input.keyId),
          sql`${keyWorkspace} = ${input.workspaceId}`
        )
      )
      .for("update")
    if (!key) throw new ApiError(404, "NOT_FOUND", "Key not found")
    if (key.referenceId !== input.actor.id && !input.isWorkspaceOwner) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only the person who made a key (or the workspace owner) can revoke it"
      )
    }
    await tx.delete(apikeys).where(eq(apikeys.id, input.keyId))
    await recordAudit(tx, {
      organizationId: input.workspaceId,
      actor: input.actor,
      action: "agent.revoke",
      target: { id: key.id, label: key.name ?? "Agente" },
      details: { note: key.start ?? undefined },
    })
  })
}

/** A client seen again within this long is not written again. */
const CLIENT_WRITE_EVERY_MS = 60_000

/**
 * Notes the program that introduced itself with a key on `initialize`. The
 * same program seen again inside a minute is not written again (the key's
 * own call counters already hit the table on every call). The merge happens
 * in SQL, next to whatever else the metadata holds.
 */
export async function noteKeyClient(
  key: Pick<VerifiedKey, "keyId" | "client" | "clientSeenAt">,
  seen: AgentClient,
  now = new Date()
) {
  const same =
    key.client?.name === seen.name && key.client.version === seen.version
  const recent =
    key.clientSeenAt !== null &&
    now.getTime() - new Date(key.clientSeenAt).getTime() < CLIENT_WRITE_EVERY_MS
  if (same && recent) return false

  const lastClient = { ...seen, seenAt: now.toISOString() }
  await getDb()
    .update(apikeys)
    .set({
      metadata: sql`(coalesce(${apikeys.metadata}::jsonb, '{}'::jsonb) || ${JSON.stringify({ lastClient })}::jsonb)::text`,
    })
    .where(eq(apikeys.id, key.keyId))
  return true
}

export type VerifiedKey = {
  keyId: string
  /** The agent's display name: the key's name. */
  name: string
  avatar: AgentAvatar
  /** The program that last introduced itself with this key. */
  client: AgentClient | null
  clientSeenAt: string | null
  workspaceId: string
  /** The person who made the key. */
  userId: string
  /** What that person sees: the key sees no more (null for every project). */
  projectScope: ProjectScope
}

export type KeyRejection = {
  status: 401 | 403 | 429
  code: string
  message: string
  retryAfterSeconds?: number
}

/**
 * Checks a bearer key: the plugin verifies the hash, expiry and rate limit
 * (and records the call), then the key must carry its workspace and the
 * person behind it must still belong to that workspace.
 */
export async function verifyAgentKey(
  key: string
): Promise<VerifiedKey | KeyRejection> {
  const result = await auth.api.verifyApiKey({ body: { key } })
  if (!result.valid || !result.key) {
    const code = result.error?.code ?? "INVALID_API_KEY"
    if (code === "RATE_LIMITED") {
      const details: unknown = Reflect.get(result.error ?? {}, "details")
      const tryAgainIn: unknown =
        details && typeof details === "object"
          ? Reflect.get(details, "tryAgainIn")
          : undefined
      return {
        status: 429,
        code: "RATE_LIMITED",
        message:
          "Too many calls with this key: slow down and try again shortly",
        ...(typeof tryAgainIn === "number"
          ? { retryAfterSeconds: Math.max(1, Math.ceil(tryAgainIn / 1000)) }
          : {}),
      }
    }
    return {
      status: 401,
      code: "INVALID_API_KEY",
      message: "The API key is invalid or was revoked",
    }
  }

  const metadata = readMetadata(result.key.metadata)
  if (!metadata.workspaceId) {
    return {
      status: 401,
      code: "INVALID_API_KEY",
      message: "This key is not bound to a workspace",
    }
  }
  const { workspaceId } = metadata

  const [member] = await getDb()
    .select({ id: members.id, role: members.role })
    .from(members)
    .where(
      and(
        eq(members.organizationId, workspaceId),
        eq(members.userId, result.key.referenceId)
      )
    )
    .limit(1)
  if (!member) {
    return {
      status: 403,
      code: "NOT_A_MEMBER",
      message:
        "The person who made this key no longer belongs to the workspace",
    }
  }

  // A key lives off its owner's access: it needs agent.create and sees the
  // projects the owner sees. Read on every call, so a change applies at once.
  const access = await resolveMemberContext(getDb(), workspaceId, member)
  if (!canGrant(access.permissions, { agent: ["create"] })) {
    return {
      status: 403,
      code: "AGENT_KEYS_DISABLED",
      message:
        "The person who made this key no longer has permission to use agent keys",
    }
  }

  const name = result.key.name ?? "Agente"
  return {
    keyId: result.key.id,
    name,
    avatar: metadata.avatar ?? defaultAgentAvatar(name),
    client: metadata.lastClient
      ? { name: metadata.lastClient.name, version: metadata.lastClient.version }
      : null,
    clientSeenAt: metadata.lastClient?.seenAt ?? null,
    workspaceId,
    userId: result.key.referenceId,
    projectScope: access.projectScope,
  }
}
