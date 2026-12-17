/**
 * Validators for conditional requests (RFC 9110 section 13).
 *
 * Every ETag here is weak (`W/"..."`): it names the representation's content,
 * not its bytes, so the same tag is right whichever Content-Encoding the
 * response ends up with, and a cache may reuse it across encodings. The tag
 * for a JSON body is a hash of the uncompressed bytes, computed before
 * compression, so a 304 costs no compression at all.
 */

/** Weak ETag of a body: wyhash (fast, non-cryptographic) plus the length. */
export function weakEtagOf(bytes: Uint8Array): string {
  const hash = Bun.hash.wyhash(bytes)
  return `W/"${hash.toString(36)}-${bytes.byteLength.toString(36)}"`
}

const opaqueTag = (tag: string) => (tag.startsWith("W/") ? tag.slice(2) : tag)

/**
 * `If-None-Match` against our ETag, with the weak comparison GET uses
 * (`W/"a"` matches `"a"`), including the `*` form and comma lists.
 */
export function ifNoneMatchHits(
  header: string | null | undefined,
  etag: string
): boolean {
  if (!header) return false
  if (header.trim() === "*") return true
  const mine = opaqueTag(etag)
  for (const candidate of header.split(",")) {
    if (opaqueTag(candidate.trim()) === mine) return true
  }
  return false
}

/** `If-Modified-Since` (only meaningful when there is no `If-None-Match`). */
export function notModifiedSince(
  header: string | null | undefined,
  mtimeMs: number
): boolean {
  if (!header) return false
  const since = Date.parse(header)
  if (Number.isNaN(since)) return false
  // HTTP dates have one-second resolution.
  return Math.floor(mtimeMs / 1000) * 1000 <= since
}
