import { mock } from "bun:test"

/**
 * An in-memory stand-in for `./objects`, for integration tests that must not
 * reach R2 (CI has no credentials). It keeps what the real store enforces:
 * a signed PUT refuses another length, a missing key is `null` on head and an
 * error on read, copy needs its source, and delete removes the key.
 *
 * Import this file BEFORE anything that loads the app.
 */
const FAKE_ORIGIN = "https://objects.test"

type Stored = {
  bytes: Uint8Array
  contentType: string | null
  cacheControl: string | null
}

const store = new Map<string, Stored>()
/** What each signed PUT URL promised, by its token. */
const slots = new Map<string, { key: string; contentLength: number }>()

function slotUrl(kind: "put" | "get", key: string, query = "") {
  return `${FAKE_ORIGIN}/${kind}/${encodeURIComponent(key)}${query}`
}

function keyOf(url: string) {
  const parsed = new URL(url)
  return decodeURIComponent(parsed.pathname.split("/").slice(2).join("/"))
}

/** What a client does with the signed URL: the PUT of the upload. */
export function putToSignedUrl(
  url: string,
  init: { contentType: string; body: Uint8Array }
) {
  const slot = slots.get(new URL(url).searchParams.get("token") ?? "")
  if (!slot || slot.key !== keyOf(url)) return 403
  if (init.body.byteLength !== slot.contentLength) return 403
  store.set(slot.key, {
    bytes: init.body.slice(),
    contentType: init.contentType,
    cacheControl: null,
  })
  return 200
}

/** The status a GET of a signed URL gets. */
export function statusOfSignedUrl(url: string) {
  return store.has(keyOf(url)) ? 200 : 404
}

function missing(key: string): never {
  throw new Error(`NoSuchKey: ${key}`)
}

const fake = {
  createPresignedPutUrl(input: {
    key: string
    contentType: string
    contentLength: number
  }) {
    const token = crypto.randomUUID()
    slots.set(token, { key: input.key, contentLength: input.contentLength })
    return Promise.resolve(slotUrl("put", input.key, `?token=${token}`))
  },
  createPresignedGetUrl(input: { key: string }) {
    return Promise.resolve(slotUrl("get", input.key))
  },
  headObject(key: string) {
    const object = store.get(key)
    return Promise.resolve(
      object
        ? {
            contentLength: object.bytes.byteLength,
            contentType: object.contentType,
          }
        : null
    )
  },
  readObjectHead(key: string, length = 16) {
    const object = store.get(key) ?? missing(key)
    return Promise.resolve(object.bytes.slice(0, length))
  },
  readObject(key: string) {
    const object = store.get(key) ?? missing(key)
    return Promise.resolve(object.bytes.slice())
  },
  copyObject(
    sourceKey: string,
    destinationKey: string,
    options?: { contentType: string; cacheControl: string }
  ) {
    const source = store.get(sourceKey) ?? missing(sourceKey)
    store.set(destinationKey, {
      bytes: source.bytes.slice(),
      contentType: options?.contentType ?? source.contentType,
      cacheControl: options?.cacheControl ?? source.cacheControl,
    })
    return Promise.resolve()
  },
  deleteObject(key: string) {
    store.delete(key)
    return Promise.resolve()
  },
  deleteObjectsWithPrefix(prefix: string) {
    for (const key of store.keys()) {
      if (key.startsWith(prefix)) store.delete(key)
    }
    return Promise.resolve()
  },
}

void mock.module("./objects", () => fake)
