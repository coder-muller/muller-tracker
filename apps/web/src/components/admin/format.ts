import type { BanDuration } from "api/admin-shared"

const SHORT_DATE = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
})

const LONG_DATE = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" })

const SESSIONS = new Intl.PluralRules("pt-BR")

export const BAN_DURATION_LABELS: Record<BanDuration, string> = {
  "1d": "1 dia",
  "7d": "7 dias",
  "30d": "30 dias",
  permanent: "Sem prazo",
}

/** "até 12 de dez." for a dated ban, nothing for one without an end. */
export function banUntil(expiresAt: string | null): string | null {
  return expiresAt ? `até ${SHORT_DATE.format(new Date(expiresAt))}` : null
}

export function banUntilLong(expiresAt: string | null): string {
  return expiresAt
    ? `até ${LONG_DATE.format(new Date(expiresAt))}`
    : "até alguém reativá-la"
}

/** "1 sessão", "3 sessões"; "Sem sessão" when nobody is signed in. */
export function sessionsLabel(count: number): string {
  if (count === 0) return "Sem sessão"
  return SESSIONS.select(count) === "one"
    ? `${count} sessão`
    : `${count} sessões`
}

/** "em 1 dispositivo", "em 3 dispositivos". */
export function devicesLabel(count: number): string {
  return SESSIONS.select(count) === "one"
    ? `${count} dispositivo`
    : `${count} dispositivos`
}
