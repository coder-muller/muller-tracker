/**
 * An opaque id (32 hex chars, within the server's ORIGIN_PATTERN). Built from
 * `getRandomValues`, which works in insecure contexts (http://<LAN-ip>) where
 * `crypto.randomUUID` does not exist.
 */
export function createOrigin(
  fill: (bytes: Uint8Array<ArrayBuffer>) => unknown = (bytes) =>
    crypto.getRandomValues(bytes)
) {
  const bytes = new Uint8Array(16)
  fill(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  )
}

/**
 * One opaque id per tab. Mutations send it; the server echoes it in the
 * `change` frame so this tab skips the refetch it already did itself.
 */
export const realtimeOrigin = createOrigin()
