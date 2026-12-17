/** Where a signed-in user lands when no `next` was given. */
export const DEFAULT_AFTER_SIGN_IN = "/inbox"

const MAX_NEXT_LENGTH = 512

function hasControlCharacter(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }

  return false
}

/**
 * The `next` param: a same-origin relative path or nothing. It must start
 * with a single "/" (never "//", which browsers read as another host, nor
 * "/\"), carry no backslash or control character, and stay short.
 */
export function safeNext(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  if (raw.length === 0 || raw.length > MAX_NEXT_LENGTH) return null
  if (!raw.startsWith("/") || raw.startsWith("//")) return null
  if (raw.includes("\\")) return null
  if (hasControlCharacter(raw)) return null

  return raw
}
