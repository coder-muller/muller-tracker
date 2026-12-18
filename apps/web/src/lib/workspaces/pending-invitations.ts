/** An invitation I can still answer: it has not passed its expiry. */
export function isPendingInvitation(
  invitation: { expiresAt: string },
  now: number
): boolean {
  return new Date(invitation.expiresAt).getTime() > now
}

/**
 * The rows an open list shows: the rows it already holds, in their order, plus
 * the invitations that arrived since (on top). A row answered on the page is
 * held too, so it stays where it is after the server stops listing it. Returns
 * `shown` itself when nothing arrived, so the caller can tell by identity.
 */
export function withArrivals<T extends { id: string }>(
  shown: readonly T[] | null,
  latest: readonly T[]
): readonly T[] {
  if (shown === null) return latest
  const known = new Set(shown.map((row) => row.id))
  const arrived = latest.filter((row) => !known.has(row.id))
  return arrived.length > 0 ? [...arrived, ...shown] : shown
}
