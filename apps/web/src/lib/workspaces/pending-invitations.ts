/** An invitation I can still answer: it has not passed its expiry. */
export function isPendingInvitation(
  invitation: { expiresAt: string },
  now: number
): boolean {
  return new Date(invitation.expiresAt).getTime() > now
}

/**
 * The rows an open list shows, in their order: the rows it already holds that
 * the server still lists or that are `held` here (answered or being answered on
 * the page, so they stay put once the server stops listing them), with the
 * invitations that arrived since on top. Rows the server dropped unanswered
 * (revoked, or expired) leave the list. Returns `shown` itself when nothing
 * changes, so the caller can tell by identity.
 */
export function withArrivals<T extends { id: string }>(
  shown: readonly T[] | null,
  latest: readonly T[],
  held: (id: string) => boolean
): readonly T[] {
  if (shown === null) return latest
  const listed = new Set(latest.map((row) => row.id))
  const known = new Set(shown.map((row) => row.id))
  const kept = shown.filter((row) => listed.has(row.id) || held(row.id))
  const arrived = latest.filter((row) => !known.has(row.id))
  if (arrived.length === 0 && kept.length === shown.length) return shown
  return [...arrived, ...kept]
}
