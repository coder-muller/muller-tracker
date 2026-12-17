const FULL = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeStyle: "short",
})

const RELATIVE = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" })

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function formatFull(iso: string): string {
  return FULL.format(new Date(iso))
}

/** "expira em 6 dias", "expira amanhã", "expira em 3 horas"; "Expirado" once it has passed. */
export function formatExpiry(iso: string, now = Date.now()): string {
  const left = new Date(iso).getTime() - now
  if (left <= 0) return "Expirado"
  if (left < HOUR) {
    return `expira ${RELATIVE.format(Math.max(1, Math.round(left / MINUTE)), "minute")}`
  }
  // Rounded, so a fresh 7-day invite reads "7 dias", not "6".
  if (left < DAY) {
    return `expira ${RELATIVE.format(Math.round(left / HOUR), "hour")}`
  }
  return `expira ${RELATIVE.format(Math.round(left / DAY), "day")}`
}

/** "Expira em 9 de dezembro de 2026, 10:00", or "Expirou em ..." once past. */
export function formatExpiryTitle(iso: string, now = Date.now()): string {
  const verb = new Date(iso).getTime() <= now ? "Expirou" : "Expira"
  return `${verb} em ${formatFull(iso)}`
}

/** Case and accent insensitive, so "joao" finds "João". */
export function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
}
