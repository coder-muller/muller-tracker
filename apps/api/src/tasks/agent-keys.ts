import { and, desc, eq, sql, type SQLWrapper } from "drizzle-orm"

import { recordAudit } from "../audit/record"
import { auth } from "../auth/server"
import { getDb } from "../db"
import { apikeys, members, users } from "../db/schema"
import { ApiError } from "../http/errors"
import {
  AGENT_KEY_NAME_MAX,
  AGENT_KEY_NAME_MIN,
  AGENT_KEYS_MAX,
  type CreatedAgentKey,
  type WireAgentKey,
} from "./agent-keys-shared"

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
  createdAt: utcIso(apikeys.createdAt),
  lastUsedAt: utcIso(apikeys.lastRequest),
}

type KeyRow = {
  id: string
  name: string | null
  start: string | null
  referenceId: string
  createdAt: string
  lastUsedAt: string | null
}

function toWire(
  row: KeyRow,
  viewerId: string,
  ownerName: string
): WireAgentKey {
  return {
    id: row.id,
    name: row.name ?? "Agente",
    start: row.start,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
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

/** Makes a key for the person, bound to the workspace; the plain key is returned once. */
export async function createAgentKey(input: {
  workspaceId: string
  user: { id: string; name: string }
  name: string
}): Promise<CreatedAgentKey> {
  const name = input.name.trim()
  if (name.length < AGENT_KEY_NAME_MIN || name.length > AGENT_KEY_NAME_MAX) {
    throw new ApiError(
      400,
      "INVALID_INPUT",
      `name: needs ${AGENT_KEY_NAME_MIN} to ${AGENT_KEY_NAME_MAX} characters`
    )
  }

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
      metadata: { workspaceId: input.workspaceId },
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
    start: created.start,
    createdAt: new Date(created.createdAt).toISOString(),
    lastUsedAt: null,
    mine: true,
    ownerName: input.user.name,
    key: created.key,
  }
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

export type VerifiedKey = {
  keyId: string
  /** The agent's display name: the key's name. */
  name: string
  workspaceId: string
  /** The person who made the key. */
  userId: string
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

  const metadata: unknown = result.key.metadata
  const workspaceId =
    metadata && typeof metadata === "object"
      ? Reflect.get(metadata, "workspaceId")
      : undefined
  if (typeof workspaceId !== "string" || workspaceId.length === 0) {
    return {
      status: 401,
      code: "INVALID_API_KEY",
      message: "This key is not bound to a workspace",
    }
  }

  const [member] = await getDb()
    .select({ id: members.id })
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

  return {
    keyId: result.key.id,
    name: result.key.name ?? "Agente",
    workspaceId,
    userId: result.key.referenceId,
  }
}
