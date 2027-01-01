import { eq, inArray, sql } from "drizzle-orm"
import { UploadError } from "muller-upload"

import { getDb } from "../db"
import { storedFiles } from "../db/schema"
import { linkOldObject, readOldObject } from "./r2"
import { uploads } from "./upload"

type Db = ReturnType<typeof getDb>
export type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0]

/** What nobody saves is deleted by the service itself after this. */
const SENT_LASTS = "1d"
const LINK_SECONDS = 24 * 60 * 60
/** A page goes without its images sooner than it waits for their addresses. */
const LINKS_WAIT = "3s"
const READ_WAIT_MS = 15_000

const hasCode = (error: unknown, ...codes: string[]) =>
  error instanceof UploadError && codes.includes(error.code)

export async function fileIdOf(key: string) {
  const [row] = await getDb()
    .select({ fileId: storedFiles.fileId })
    .from(storedFiles)
    .where(eq(storedFiles.key, key))
  return row?.fileId ?? null
}

const register = (key: string, fileId: string) =>
  getDb()
    .insert(storedFiles)
    .values({ key, fileId })
    .onConflictDoNothing()
    .returning({ key: storedFiles.key })

/** Where the browser PUTs the bytes, and the headers signed with the address. */
export async function createUploadTicket(input: {
  key: string
  contentType: string
  contentLength: number
}) {
  const ticket = await uploads().begin({
    path: input.key.replace(/^tmp\//, ""),
    size: input.contentLength,
    contentType: input.contentType,
    expiresIn: SENT_LASTS,
  })
  await register(input.key, ticket.id)
  return { url: ticket.uploadUrl, headers: ticket.headers }
}

/**
 * Brings an object of the old bucket to the service, under a tmp key and as
 * temporary as an upload. Answers its file, or null when it is not there.
 */
export async function bringOver(oldKey: string, tmpKey: string) {
  const object = await readOldObject(oldKey)
  if (!object) return null
  const file = await uploads()
    .put(oldKey.replace(/^tmp\//, ""), object.bytes, {
      contentType: object.contentType,
      expiresIn: SENT_LASTS,
    })
    .catch((error: unknown) => {
      if (!(error instanceof UploadError)) throw error
      // Without its cause, which may carry the signed address, for the log.
      // oxlint-disable-next-line eslint/preserve-caught-error -- same
      throw new UploadError(error.code, error.message)
    })
  const [row] = await register(tmpKey, file.id)
  // Somebody else brought it first: this one goes by itself.
  return row ? file.id : fileIdOf(tmpKey)
}

/** What was sent under a tmp key; null when nothing arrived. */
export async function headObject(tmpKey: string) {
  // No row: sent, or replaced, by the version that used the old bucket.
  const fileId = (await fileIdOf(tmpKey)) ?? (await bringOver(tmpKey, tmpKey))
  if (!fileId) return null
  try {
    const file = await uploads().complete(fileId)
    return { contentLength: file.size, contentType: file.contentType }
  } catch (error) {
    if (hasCode(error, "UPLOAD_NOT_FOUND", "FILE_NOT_FOUND")) return null
    throw error
  }
}

/** The object, or only its first `length` bytes; null when there is none. */
export async function readObject(key: string, length?: number) {
  const fileId = await fileIdOf(key)
  if (!fileId) return (await readOldObject(key))?.bytes ?? null

  // A whole image is asked for again and again: its link is one already made.
  if (!length) await linkFiles([fileId])
  const url = length
    ? (await uploads().links([fileId], { expiresIn: "1m" })).get(fileId)?.url
    : links.get(fileId)?.url
  if (!url) return null

  const response = await fetch(url, {
    signal: AbortSignal.timeout(READ_WAIT_MS),
    headers: length ? { range: `bytes=0-${length - 1}` } : {},
  }).catch(() => null)
  if (response?.status === 404) {
    links.delete(fileId)
    return null
  }
  const bytes = response?.ok ? await response.bytes().catch(() => null) : null
  // Never bun's own error: it carries the address, which opens the file.
  if (!bytes) throw new Error("Could not read from the image storage")
  return bytes
}

/** The links given out, by file: the same one while half its time is left. */
const links = new Map<string, { url: string; until: number }>()

async function linkFiles(fileIds: string[]) {
  const now = Date.now()
  for (const [id, { until }] of links) if (until < now) links.delete(id)
  const missing = fileIds.filter((id) => !links.has(id))
  if (missing.length === 0) return
  const made = await uploads().links(missing, {
    expiresIn: LINK_SECONDS,
    timeout: LINKS_WAIT,
  })
  for (const [id, { url }] of made) {
    links.set(id, { url, until: now + (LINK_SECONDS / 2) * 1000 })
  }
}

/**
 * Addresses that open the objects for some hours, by key, in one call. An
 * object that is gone has none; no new one has when the service does not answer.
 */
export async function linkObjects(keys: string[]) {
  const urls = new Map<string, string>()
  if (keys.length === 0) return urls
  const rows = await getDb()
    .select({ key: storedFiles.key, fileId: storedFiles.fileId })
    .from(storedFiles)
    .where(inArray(storedFiles.key, keys))
  const fileIds = new Map(rows.map((row) => [row.key, row.fileId]))
  await linkFiles([...fileIds.values()]).catch((error: unknown) => {
    console.error("[images] could not link images", error)
  })
  await Promise.all(
    keys.map(async (key) => {
      const fileId = fileIds.get(key)
      const url = fileId ? links.get(fileId)?.url : await linkOldObject(key)
      if (url) urls.set(key, url)
    })
  )
  return urls
}

/**
 * Makes a sent object permanent at the service; false when it is gone. Always
 * before its final key: a final key never has a file that goes by itself.
 */
export async function keepObject(tmpKey: string) {
  const fileId = await fileIdOf(tmpKey)
  if (!fileId) return false
  try {
    await uploads().keep(fileId)
    return true
  } catch (error) {
    if (hasCode(error, "FILE_NOT_FOUND")) return false
    throw error
  }
}

/**
 * Gives an object another key, in the transaction of the record that stops or
 * starts pointing at it; false when there is none. One already there (a call
 * repeated after its answer was lost) counts as moved.
 */
export async function moveObject(tx: Executor, from: string, to: string) {
  // The one there first: two rows cannot have the same key.
  for (const key of [to, from]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- the second only without the first
    const moved = await tx
      .update(storedFiles)
      .set({ key: to, createdAt: new Date() })
      .where(eq(storedFiles.key, key))
      .returning({ key: storedFiles.key })
    if (moved.length > 0) return true
  }
  return false
}

export const TRASH_PREFIX = "trash/"
/** The key of a file nobody can save or see any more; `sweepImages` ends it. */
export const trashKey = sql`${TRASH_PREFIX}::text || ${storedFiles.fileId}`
