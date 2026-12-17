import { eq, inArray } from "drizzle-orm"

import { app } from "../app"
import { getDb } from "../db"
import { users, workspaces } from "../db/schema"

const ORIGIN = "http://localhost:5173"
const PASSWORD = "Senha1234"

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
 * A real account with a verified email, signed in, and a workspace it owns:
 * the setup every tracker integration test starts from. Each call makes its
 * own, so test files never share rows.
 */
export async function createTestWorkspace(
  label: string
): Promise<TestWorkspace> {
  const db = getDb()
  const suffix = crypto.randomUUID().slice(0, 8)
  const email = `it-${label}-${suffix}@example.com`
  const userName = `Pessoa ${label}`

  const signUp = await request(
    "POST",
    "/auth/sign-up/email",
    { name: userName, email, password: PASSWORD },
    {}
  )
  if (signUp.status !== 200) throw new Error(`sign-up failed: ${signUp.status}`)
  await db
    .update(users)
    .set({ emailVerified: true })
    .where(eq(users.email, email))

  const signIn = await request(
    "POST",
    "/auth/sign-in/email",
    { email, password: PASSWORD },
    {}
  )
  if (signIn.status !== 200) throw new Error(`sign-in failed: ${signIn.status}`)
  const cookie = signIn.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0])
    .join("; ")

  const created = await request(
    "POST",
    "/auth/organization/create",
    { name: `Equipe ${label} ${suffix}`, slug: "x" },
    { cookie }
  )
  if (created.status !== 200)
    throw new Error(`workspace failed: ${created.status}`)
  const workspace = await read<{ id: string }>(created)
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
  if (!user) throw new Error("user missing")

  return {
    userId: user.id,
    userName,
    workspaceId: workspace.id,
    call: (method, path, body) =>
      request(method, path, body, {
        cookie,
        "x-workspace-id": workspace.id,
      }),
    cleanup: async () => {
      await db.delete(workspaces).where(inArray(workspaces.id, [workspace.id]))
      await db.delete(users).where(eq(users.email, email))
    },
  }
}
