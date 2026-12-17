import { eq } from "drizzle-orm"

import { app } from "../app"
import { getDb } from "../db"
import { apikeys, members, sessions, users, workspaces } from "../db/schema"
import { signedSessionCookie } from "../realtime/integration-support"

const ORIGIN = "http://localhost:5173"

/** The JSON body as the shape the test expects (it asserts on it right after). */
export async function read<T>(res: Response): Promise<T> {
  const body: unknown = await res.json()
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper: the assertions that follow check the shape
  return body as T
}

async function request(
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string>
) {
  return app.request(`/api${path}`, {
    method,
    headers: {
      origin: ORIGIN,
      "content-type": "application/json",
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export type TestWorkspace = {
  userId: string
  userName: string
  workspaceId: string
  /** Calls /api{path} as the signed-in person, scoped to the workspace. */
  call: (method: string, path: string, body?: unknown) => Promise<Response>
  /** Removes everything the test created. */
  cleanup: () => Promise<void>
}

/**
 * An account with a verified email, a session, and a workspace it owns: the
 * setup every tracker integration test starts from. The rows are written
 * directly (like the realtime suite does), so no test spends better-auth's
 * per-minute limits on sign-up and sign-in. Each call makes its own, so test
 * files never share rows.
 */
export async function createTestWorkspace(
  label: string
): Promise<TestWorkspace> {
  const db = getDb()
  const prefix = `tk${label}${crypto.randomUUID().slice(0, 8)}`
  const userId = `${prefix}-user`
  const workspaceId = `${prefix}-ws`
  const userName = `Pessoa ${label}`
  const now = new Date()

  await db.insert(users).values({
    id: userId,
    name: userName,
    email: `${prefix}@example.com`,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  })
  await db.insert(workspaces).values({
    id: workspaceId,
    name: `Equipe ${label}`,
    slug: workspaceId,
    createdAt: now,
  })
  await db.insert(members).values({
    id: `${prefix}-member`,
    organizationId: workspaceId,
    userId,
    role: "owner",
    createdAt: now,
  })
  const token = `${prefix}-token-${crypto.randomUUID()}`
  await db.insert(sessions).values({
    id: `${prefix}-session`,
    token,
    userId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
    activeOrganizationId: workspaceId,
  })
  const cookie = await signedSessionCookie(token)

  return {
    userId,
    userName,
    workspaceId,
    call: (method, path, body) =>
      request(method, path, body, { cookie, "x-workspace-id": workspaceId }),
    cleanup: async () => {
      // Keys name their person without a foreign key, so they go by hand.
      await db.delete(apikeys).where(eq(apikeys.referenceId, userId))
      await db.delete(workspaces).where(eq(workspaces.id, workspaceId))
      await db.delete(users).where(eq(users.id, userId))
    },
  }
}
