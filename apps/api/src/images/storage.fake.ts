import { spyOn } from "bun:test"
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  S3Client,
} from "@aws-sdk/client-s3"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import postgres from "postgres"

import { getDb } from "../db"

/**
 * Müller Upload as its API is in 0.2, behind the real SDK (it takes the place
 * of `fetch`), and the old R2 bucket, behind the real S3 client. Both in
 * memory, over a database of its own: the sweep and the copy look at every
 * image there is, which must never be those of a developer.
 */
const SERVICE = "https://upload.test"
const DAY_MS = 24 * 60 * 60 * 1000

const ENV = {
  MULLER_UPLOAD_KEY: "mu_test",
  MULLER_UPLOAD_URL: SERVICE,
  R2_ACCOUNT_ID: "old",
  R2_ACCESS_KEY_ID: "old",
  R2_SECRET_ACCESS_KEY: "old",
  R2_BUCKET: "old-images",
}

type Bytes = Uint8Array<ArrayBuffer>
type SentFile = {
  contentType: string
  size: number
  /** Null until they arrive. */
  bytes: Bytes | null
  isTemporary: boolean
}

export const storage = {
  /** What Müller Upload has, by file id. */
  files: new Map<string, SentFile>(),
  /** What the old bucket has, by key. */
  old: new Map<string, Bytes>(),
  visibility: "private",
  /** The calls (`keep`, `delete`, …) that answer this code instead. */
  broken: new Map<string, string>(),
  /** Run once, right after the next call of that name was done. */
  after: null as { name: string; run: () => Promise<unknown> } | null,
  reset() {
    storage.files.clear()
    storage.old.clear()
    storage.broken.clear()
    storage.visibility = "private"
    storage.after = null
  },
}

const refuse = (status: number, code: string) =>
  Response.json({ code, message: code }, { status })
const missing = () => refuse(404, "FILE_NOT_FOUND")

const linkTo = (id: string) => ({
  id,
  url: `${SERVICE}/f/${id}/a.webp?expira=1&chave=secret`,
  expiresAt: null,
})

const wire = (id: string, file: SentFile) =>
  Response.json({
    file: { id, size: file.size, contentType: file.contentType },
  })

/** The name of a call and the file it is about. */
function callOf(method: string, path: string) {
  if (path === "/files") return { name: "begin", id: "" }
  if (path === "/files/delete") return { name: "delete", id: "" }
  const [, first = "", id = "", action = ""] = path.split("/")
  return first === "files"
    ? { name: action || method, id }
    : { name: first, id }
}

type Body = {
  ids?: string[]
  size?: number
  contentType?: string
  expiresIn?: number
}

function answer(name: string, id: string, body: Body) {
  const { files } = storage
  const file = files.get(id)
  const ids = body.ids ?? []
  switch (name) {
    case "bucket":
      return Response.json({ bucket: { visibility: storage.visibility } })
    case "begin": {
      const newId = crypto.randomUUID()
      const contentType = body.contentType ?? ""
      files.set(newId, {
        contentType,
        size: body.size ?? 0,
        bytes: null,
        isTemporary: body.expiresIn === DAY_MS / 1000,
      })
      return Response.json({
        id: newId,
        uploadUrl: `https://bytes.test/${newId}`,
        headers: { "content-type": contentType, "if-none-match": "*" },
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      })
    }
    case "complete":
      if (file && !file.bytes) return refuse(409, "UPLOAD_NOT_FOUND")
      return file ? wire(id, file) : missing()
    case "keep":
      if (!file?.bytes) return missing()
      file.isTemporary = false
      return wire(id, file)
    case "link":
      return file?.bytes ? Response.json(linkTo(id)) : missing()
    case "links":
      return Response.json({
        links: ids.filter((one) => files.get(one)?.bytes).map(linkTo),
        missing: ids.filter((one) => !files.get(one)?.bytes),
      })
    case "delete":
      return Response.json({ deleted: ids.filter((one) => files.delete(one)) })
    default:
      throw new Error(`Not a call the app makes: ${name}`)
  }
}

async function serve(request: Request): Promise<Response> {
  const { origin, pathname } = new URL(request.url)
  if (origin === "https://bytes.test") {
    const file = storage.files.get(pathname.slice(1))
    const bytes = new Uint8Array(await request.arrayBuffer())
    const isSigned =
      request.headers.get("content-type") === file?.contentType &&
      request.headers.get("if-none-match") === "*" &&
      bytes.length === file?.size
    if (!file || !isSigned) return new Response(null, { status: 403 })
    file.bytes = bytes
    return new Response()
  }
  if (origin !== SERVICE) throw new Error(`Not for the tests: ${origin}`)
  if (pathname.startsWith("/f/")) {
    const bytes = storage.files.get(pathname.split("/")[2] ?? "")?.bytes
    if (!bytes) return new Response(null, { status: 404 })
    const range = /^bytes=0-(\d+)$/.exec(request.headers.get("range") ?? "")
    return range
      ? new Response(bytes.slice(0, Number(range[1]) + 1), { status: 206 })
      : new Response(bytes)
  }

  const { name, id } = callOf(
    request.method,
    pathname.replace(/^\/api\/v1/, "")
  )
  const code = storage.broken.get(name)
  if (code) return refuse(403, code)
  const text = await request.text()
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what the SDK sends
  const response = answer(name, id, (text ? JSON.parse(text) : {}) as Body)
  if (storage.after?.name === name) {
    const { run } = storage.after
    storage.after = null
    await run()
  }
  return response
}

function sendToOld(command: unknown) {
  const { old } = storage
  if (command instanceof GetObjectCommand) {
    const bytes = old.get(command.input.Key ?? "")
    if (!bytes) throw new NoSuchKey({ message: "NoSuchKey", $metadata: {} })
    const extension = command.input.Key?.split(".").at(-1) ?? ""
    return {
      ContentType: `image/${extension.replace("jpg", "jpeg")}`,
      Body: { transformToByteArray: () => Promise.resolve(bytes) },
    }
  }
  if (command instanceof ListObjectsV2Command) {
    const prefix = command.input.Prefix ?? ""
    const keys = [...old.keys()].filter((key) => key.startsWith(prefix))
    return { Contents: keys.map((Key) => ({ Key })) }
  }
  if (command instanceof DeleteObjectsCommand) {
    for (const { Key } of command.input.Delete?.Objects ?? []) {
      old.delete(Key ?? "")
    }
    return {}
  }
  throw new Error("Nothing else is asked of the old bucket")
}

async function createDatabase() {
  const url = new URL(process.env.DATABASE_URL ?? "")
  url.searchParams.delete("schema")
  const name = `images_test_${crypto.randomUUID().replaceAll("-", "")}`
  const admin = postgres(url.href, { max: 1 })
  await admin`create database ${admin(name)}`
  url.pathname = `/${name}`
  return {
    url: url.href,
    drop: async () => {
      await admin`drop database ${admin(name)} with (force)`
      await admin.end()
    },
  }
}

/** Call it before anything reads the env; answers how to end it. */
export async function startStorage() {
  const before = { ...process.env }
  const database = await createDatabase()
  Object.assign(process.env, ENV, { DATABASE_URL: database.url })
  await migrate(getDb(), {
    migrationsFolder: new URL("../../drizzle", import.meta.url).pathname,
  })
  const spies = [
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part of `fetch` that is used
    spyOn(globalThis, "fetch").mockImplementation(((
      input: string,
      init?: RequestInit
    ) => serve(new Request(input, init))) as typeof fetch),
    spyOn(S3Client.prototype, "send").mockImplementation((command: unknown) =>
      Promise.resolve().then(() => sendToOld(command))
    ),
  ]
  return async () => {
    for (const spy of spies) spy.mockRestore()
    await getDb().$client.end({ timeout: 1 })
    await database.drop()
    for (const name of [...Object.keys(ENV), "DATABASE_URL"]) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  }
}
