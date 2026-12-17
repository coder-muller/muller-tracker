/**
 * Passkey deletion integration suite: a real API process, real Postgres.
 * Needs the local database from the root .env (`bun run test:integration`).
 *
 * Removing a passkey takes away a way into the account, so a session alone
 * must not be enough: better-auth's own delete route is closed and ours
 * spends the emailed code (or a passkey assertion, covered by the passkey
 * unit tests) first.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { eq, like } from "drizzle-orm"

import { getDb } from "../db"
import { passkeys, verifications } from "../db/schema"
import { getEnv } from "../env"
import {
  call,
  cleanupFixtures,
  createFixtures,
  startApi,
  stringAt,
  type ApiProcess,
  type Fixtures,
} from "../realtime/integration-support"
import {
  confirmationIdentifier,
  encodeStoredCode,
  hashConfirmationCode,
} from "./confirmation-code"

let api: ApiProcess
let fx: Fixtures
let leftovers = -1

const CODE = "123456"

beforeAll(async () => {
  api = await startApi()
  fx = await createFixtures()
}, 60_000)

afterAll(async () => {
  await api?.stop()
  if (fx) {
    await getDb()
      .delete(verifications)
      .where(like(verifications.identifier, `%${fx.prefix}%`))
    leftovers = await cleanupFixtures(fx.prefix)
  }
  expect(leftovers).toBe(0)
}, 30_000)

let counter = 0

async function addPasskey(userId: string) {
  const id = `${fx.prefix}-pk-${(counter += 1)}`
  await getDb()
    .insert(passkeys)
    .values({
      id,
      name: "Test passkey",
      publicKey: "AAAA",
      userId,
      credentialID: `${id}-credential`,
      counter: 0,
      deviceType: "multiDevice",
      backedUp: true,
      createdAt: new Date(),
    })
  return id
}

const stillThere = async (id: string) =>
  (await getDb().$count(passkeys, eq(passkeys.id, id))) === 1

/** What the confirmation email would have carried, stored the way the API does. */
async function issueCode(userId: string) {
  const identifier = confirmationIdentifier("delete-passkey", userId)
  const now = new Date()
  await getDb()
    .delete(verifications)
    .where(eq(verifications.identifier, identifier))
  await getDb()
    .insert(verifications)
    .values({
      id: crypto.randomUUID(),
      identifier,
      value: encodeStoredCode(
        hashConfirmationCode(getEnv().BETTER_AUTH_SECRET, identifier, CODE),
        0
      ),
      expiresAt: new Date(now.getTime() + 10 * 60_000),
      createdAt: now,
      updatedAt: now,
    })
  return identifier
}

describe("deleting a passkey", () => {
  test("needs a session", async () => {
    const id = await addPasskey(fx.owner.userId)
    const response = await fetch(`${api.base}/api/account/passkeys/${id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: CODE }),
    })
    expect(response.status).toBe(401)
    expect(await stillThere(id)).toBe(true)
  })

  test("better-auth's own delete route is closed to a session alone", async () => {
    const id = await addPasskey(fx.owner.userId)
    const res = await call(
      api,
      fx.owner,
      "POST",
      "/api/auth/passkey/delete-passkey",
      {
        body: { id },
        headers: { origin: new URL(getEnv().BETTER_AUTH_URL).origin },
      }
    )
    expect(res.status).toBe(404)
    expect(await stillThere(id)).toBe(true)
  })

  test("a session without a proof cannot remove it", async () => {
    const id = await addPasskey(fx.owner.userId)
    const res = await call(
      api,
      fx.owner,
      "DELETE",
      `/api/account/passkeys/${id}`,
      {
        body: {},
      }
    )
    expect(res.status).toBe(400)
    expect(stringAt(res.json, "code")).toBe("INVALID_PROOF")
    expect(await stillThere(id)).toBe(true)
  })

  test("a wrong code cannot remove it", async () => {
    const id = await addPasskey(fx.owner.userId)
    await issueCode(fx.owner.userId)
    const wrong = await call(
      api,
      fx.owner,
      "DELETE",
      `/api/account/passkeys/${id}`,
      {
        body: { code: "000000" },
      }
    )
    expect(wrong.status).toBe(400)
    expect(stringAt(wrong.json, "code")).toBe("INVALID_CODE")
    expect(await stillThere(id)).toBe(true)
  })

  test("someone else's passkey answers 404 and does not spend the code", async () => {
    const theirs = await addPasskey(fx.member.userId)
    const identifier = await issueCode(fx.owner.userId)
    const res = await call(
      api,
      fx.owner,
      "DELETE",
      `/api/account/passkeys/${theirs}`,
      {
        body: { code: CODE },
      }
    )
    expect(res.status).toBe(404)
    expect(stringAt(res.json, "code")).toBe("PASSKEY_NOT_FOUND")
    expect(await stillThere(theirs)).toBe(true)
    expect(
      await getDb().$count(
        verifications,
        eq(verifications.identifier, identifier)
      )
    ).toBe(1)
  })

  test("the right code removes it, once", async () => {
    const id = await addPasskey(fx.owner.userId)
    const identifier = await issueCode(fx.owner.userId)
    const res = await call(
      api,
      fx.owner,
      "DELETE",
      `/api/account/passkeys/${id}`,
      {
        body: { code: CODE },
      }
    )
    expect(res.status).toBe(200)
    expect(await stillThere(id)).toBe(false)
    expect(
      await getDb().$count(
        verifications,
        eq(verifications.identifier, identifier)
      )
    ).toBe(0)

    const again = await addPasskey(fx.owner.userId)
    const replay = await call(
      api,
      fx.owner,
      "DELETE",
      `/api/account/passkeys/${again}`,
      {
        body: { code: CODE },
      }
    )
    expect(replay.status).toBe(400)
    expect(stringAt(replay.json, "code")).toBe("INVALID_CODE")
    expect(await stillThere(again)).toBe(true)
  })
})
