import { getEnv } from "../env"

/**
 * Secrets at rest (the app's private key and client secret, people's GitHub
 * tokens) are AES-256-GCM blobs. The key comes from `BETTER_AUTH_SECRET`
 * through HKDF with one `info` per purpose, so a blob made for one purpose
 * never opens as another, and no new variable is needed.
 *
 * Format: `v1.<iv>.<ciphertext+tag>`, base64url.
 */
export type SecretPurpose = "app-secrets" | "user-tokens" | "state"

const VERSION = "v1"
const IV_BYTES = 12
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function toBase64Url(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("base64url")
}

function fromBase64Url(value: string) {
  return new Uint8Array(Buffer.from(value, "base64url"))
}

function defaultSecret() {
  return getEnv().BETTER_AUTH_SECRET
}

async function deriveBits(secret: string, purpose: SecretPurpose) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "HKDF",
    false,
    ["deriveBits"]
  )
  return crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("muller-tracker"),
      info: encoder.encode(`github:${purpose}`),
    },
    material,
    256
  )
}

async function aesKey(secret: string, purpose: SecretPurpose) {
  return crypto.subtle.importKey(
    "raw",
    await deriveBits(secret, purpose),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"]
  )
}

export async function encryptSecret(
  plain: string,
  purpose: SecretPurpose,
  secret: string = defaultSecret()
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(purpose) },
    await aesKey(secret, purpose),
    encoder.encode(plain)
  )
  return `${VERSION}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(sealed))}`
}

/** Throws when the blob is malformed, was made for another purpose, or was changed. */
export async function decryptSecret(
  blob: string,
  purpose: SecretPurpose,
  secret: string = defaultSecret()
): Promise<string> {
  const [version, iv, sealed, extra] = blob.split(".")
  if (version !== VERSION || !iv || !sealed || extra !== undefined) {
    throw new Error("Unreadable secret")
  }
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64Url(iv),
      additionalData: encoder.encode(purpose),
    },
    await aesKey(secret, purpose),
    fromBase64Url(sealed)
  )
  return decoder.decode(plain)
}

// ---------------------------------------------------------------------------
// Signed state: what GitHub hands back on a redirect
// ---------------------------------------------------------------------------

export type StatePurpose = "manifest" | "oauth" | "install"

type StatePayload = {
  /** What the state is for: a state made for one flow never passes for another. */
  p: StatePurpose
  /** The person it was made for. */
  u: string
  /** The workspace (install flow). */
  o?: string
  /** A path of the web app to land on afterwards. */
  r?: string
  /** Expiry, ms since epoch. */
  e: number
  /** Makes every state different. */
  n: string
}

const STATE_TTL_MS = 10 * 60 * 1000

async function hmacKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    await deriveBits(secret, "state"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  )
}

export async function signState(
  input: {
    purpose: StatePurpose
    userId: string
    organizationId?: string
    returnTo?: string | undefined
  },
  options: { secret?: string; now?: number } = {}
): Promise<string> {
  const payload: StatePayload = {
    p: input.purpose,
    u: input.userId,
    ...(input.organizationId ? { o: input.organizationId } : {}),
    ...(input.returnTo ? { r: input.returnTo } : {}),
    e: (options.now ?? Date.now()) + STATE_TTL_MS,
    n: toBase64Url(crypto.getRandomValues(new Uint8Array(12))),
  }
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)))
  const mac = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(options.secret ?? defaultSecret()),
    encoder.encode(body)
  )
  return `${body}.${toBase64Url(new Uint8Array(mac))}`
}

export type StateCheck =
  | { ok: true; payload: StatePayload }
  | { ok: false; reason: "invalid" | "expired" }

/** The payload of a state made here, for this person and this flow, still in time. */
export async function verifyState(
  state: string | undefined,
  expected: { purpose: StatePurpose; userId: string },
  options: { secret?: string; now?: number } = {}
): Promise<StateCheck> {
  const [body, mac, extra] = (state ?? "").split(".")
  if (!body || !mac || extra !== undefined)
    return { ok: false, reason: "invalid" }
  const valid = await crypto.subtle
    .verify(
      "HMAC",
      await hmacKey(options.secret ?? defaultSecret()),
      fromBase64Url(mac),
      encoder.encode(body)
    )
    .catch(() => false)
  if (!valid) return { ok: false, reason: "invalid" }
  let payload: unknown
  try {
    payload = JSON.parse(decoder.decode(fromBase64Url(body)))
  } catch {
    return { ok: false, reason: "invalid" }
  }
  if (!isStatePayload(payload)) return { ok: false, reason: "invalid" }
  if (payload.p !== expected.purpose || payload.u !== expected.userId) {
    return { ok: false, reason: "invalid" }
  }
  if (payload.e <= (options.now ?? Date.now())) {
    return { ok: false, reason: "expired" }
  }
  return { ok: true, payload }
}

function isStatePayload(value: unknown): value is StatePayload {
  if (!value || typeof value !== "object") return false
  const record: Record<string, unknown> = { ...value }
  return (
    (record.p === "manifest" ||
      record.p === "oauth" ||
      record.p === "install") &&
    typeof record.u === "string" &&
    typeof record.e === "number" &&
    typeof record.n === "string" &&
    (record.o === undefined || typeof record.o === "string") &&
    (record.r === undefined || typeof record.r === "string")
  )
}
