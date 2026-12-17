/**
 * Rules of the platform admin area shared by the API and the web app. Pure:
 * no database, no env.
 */

/** The only role that opens /admin. Set by hand in SQL, never by the app. */
export const ADMIN_ROLE = "admin"

const ADMIN_ACTIONS = [
  "user.ban",
  "user.unban",
  "user.sessions_revoke",
  "user.remove",
] as const

export type AdminAction = (typeof ADMIN_ACTIONS)[number]

export type AdminAuditDetails = {
  reason?: string
  /** ISO date the ban lifts by itself; absent for a permanent ban. */
  expiresAt?: string
  /** Sessions that were open when the action ended them. */
  sessions?: number
}

/** How long a ban lasts; `null` is until someone lifts it. */
export const BAN_DURATIONS = {
  "1d": 24 * 60 * 60,
  "7d": 7 * 24 * 60 * 60,
  "30d": 30 * 24 * 60 * 60,
  permanent: null,
} as const satisfies Record<string, number | null>

export type BanDuration = keyof typeof BAN_DURATIONS

/** In the order they are offered; a tuple so `z.enum` accepts it. */
export const BAN_DURATION_KEYS = [
  "1d",
  "7d",
  "30d",
  "permanent",
] as const satisfies readonly BanDuration[]

export const BAN_REASON_MAX_LENGTH = 200
export const ADMIN_PAGE_SIZE = 30

/** Where the hidden part of an address goes. */
const MASK = "•••"

/**
 * Shows just enough of an address to tell two people with the same name
 * apart, without the list working as a directory: the first two letters of
 * the local part (one when it is that short) and the domain.
 * `guilherme@muller.sh` → `gu•••@muller.sh`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@")
  if (at <= 0) return MASK
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  const shown = local.length <= 3 ? 1 : 2
  return `${Array.from(local).slice(0, shown).join("")}${MASK}@${domain}`
}

/** A ban whose date has passed no longer holds (better-auth lifts it on the next sign-in). */
export function isBanActive(
  banned: boolean | null,
  banExpires: Date | string | null,
  now = Date.now()
): boolean {
  if (!banned) return false
  if (banExpires === null) return true
  return new Date(banExpires).getTime() > now
}
