import type { AgentClient, AgentIcon } from "api/tasks-shared"

import { relativeTime } from "@/lib/tasks/format"

export const AGENT_ICON_LABEL: Record<AgentIcon, string> = {
  initials: "Iniciais",
  robot: "Robô",
  sparkles: "Faíscas",
  terminal: "Terminal",
  code: "Código",
  cpu: "Chip",
  bolt: "Raio",
  brain: "Cérebro",
}

const SKIPPED = new Set([
  "a",
  "o",
  "as",
  "os",
  "no",
  "na",
  "nos",
  "nas",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "em",
  "e",
  "the",
  "of",
  "on",
  "in",
  "at",
  "and",
])

/** "Codex no Mac" → "CM", "Claude" → "CL": the first and last words that count. */
export function agentInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((word) => Array.from(word.replace(/[^\p{L}\p{N}]/gu, "")))
    .filter((letters) => letters.length > 0)
  const meaningful = words.filter(
    (letters) => !SKIPPED.has(letters.join("").toLowerCase())
  )
  const pool = meaningful.length > 0 ? meaningful : words
  const first = pool[0]
  const last = pool.at(-1)
  if (!first || !last) return "?"
  const letters =
    pool.length === 1 ? first.slice(0, 2) : [first[0] ?? "", last[0] ?? ""]
  return letters.join("").toLocaleUpperCase("pt-BR")
}

const CLIENT_NAMES: Record<string, string> = {
  "claude-code": "Claude Code",
  "claude-ai": "Claude",
  codex: "Codex CLI",
  "codex-cli": "Codex CLI",
  "codex-mcp-client": "Codex CLI",
  cursor: "Cursor",
  "cursor-vscode": "Cursor",
}

/**
 * "Codex CLI 0.9": the client's own name made friendly when it is a known
 * one, as it came otherwise. Only the client is named, never a model.
 */
export function clientName(
  client: AgentClient | null | undefined
): string | null {
  const raw = client?.name.trim()
  if (!raw) return null
  const name = CLIENT_NAMES[raw.toLowerCase()] ?? raw
  const version = client?.version?.trim()
  return version ? `${name} ${version}` : name
}

/**
 * The tooltip of an agent holding a task, one line each: its name, how long
 * it has been on the task ("trabalhando há 12 min") and, when it has
 * sent one, its last sign of life ("último sinal há 2 min").
 */
export function holdLines(
  hold: {
    name: string
    claimedAt: string | null
    lastSignalAt: string | null
  },
  now = Date.now()
): string[] {
  const lines = [hold.name]
  if (hold.claimedAt) {
    const since = relativeTime(hold.claimedAt, now)
    // "há 12 min" reads on its own; "agora", "ontem" and dates need "desde".
    lines.push(
      since.startsWith("há")
        ? `trabalhando ${since}`
        : `trabalhando desde ${since}`
    )
  }
  if (hold.lastSignalAt) {
    lines.push(`último sinal ${relativeTime(hold.lastSignalAt, now)}`)
  }
  return lines
}
