/**
 * Agent API keys, client-safe: the limits the server enforces and the web
 * mirrors, and the wire shapes of the key list. Keys are made by the
 * better-auth API key plugin (see `auth/server.ts`).
 */

/** Every key starts with this, so a leaked one is easy to recognise and revoke. */
export const AGENT_KEY_PREFIX = "mtk_"
export const AGENT_KEY_NAME_MIN = 2
export const AGENT_KEY_NAME_MAX = 60
/** Keys per person per workspace: far past honest use. */
export const AGENT_KEYS_MAX = 20
/** Calls one key may make per window. */
export const AGENT_KEY_RATE_MAX = 120
export const AGENT_KEY_RATE_WINDOW_MS = 60_000

export type WireAgentKey = {
  id: string
  /** The agent's display name ("Claude Code no Mac"). */
  name: string
  /** The first characters, to recognise the key in a list. */
  start: string | null
  createdAt: string
  /** The last call made with the key; null if it was never used. */
  lastUsedAt: string | null
  /** Whether the person looking made it (only theirs can be revoked by them). */
  mine: boolean
  /** Who made it. */
  ownerName: string
}

export type CreatedAgentKey = WireAgentKey & {
  /** The whole key: shown once, never stored in the clear. */
  key: string
}
