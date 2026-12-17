const HEX = "0123456789abcdef"

let lastMs = 0
let counter = 0

/** `bytes` as lower-case hex pairs. */
function hex(bytes: Uint8Array) {
  let out = ""
  for (const byte of bytes) out += HEX[byte >> 4] + HEX[byte & 15]
  return out
}

/**
 * A UUIDv7 that never goes backwards inside this process: the millisecond
 * stamp comes first and a 12-bit counter (RFC 9562, method 1) orders ids made
 * in the same millisecond. Keyset cursors page by id, so "newest first" must
 * be a strict order, not only a millisecond one.
 */
export function newId(now = Date.now()): string {
  let ms = Math.max(now, lastMs)
  if (ms === lastMs) {
    counter += 1
    if (counter > 0xfff) {
      // 4096 ids in one millisecond: borrow the next one.
      ms += 1
      counter = 0
    }
  } else {
    // Start anywhere in the lower half so a rollover is a long way off.
    counter = Math.floor(Math.random() * 0x800)
  }
  lastMs = ms

  const random = crypto.getRandomValues(new Uint8Array(8))
  const time = ms.toString(16).padStart(12, "0")
  const high = (0x7000 | counter).toString(16).padStart(4, "0")
  // Variant bits: 10xxxxxx.
  random[0] = (random[0] & 0x3f) | 0x80
  const rest = hex(random)
  return `${time.slice(0, 8)}-${time.slice(8)}-${high}-${rest.slice(0, 4)}-${rest.slice(4)}`
}

/** The moment an id made by `newId` was created. */
export function idTime(id: string): Date {
  return new Date(Number.parseInt(id.replace("-", "").slice(0, 12), 16))
}

const ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function isId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value)
}
