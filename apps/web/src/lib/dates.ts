export const LOCALE = "pt-BR"

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

/** "2026-12-05": the local day of `date`, sortable and a stable key. */
export function toDateKey(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/** Keeps the time of day (wall clock), like `setDate` does across DST. */
function addDays(date: Date, amount: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

/** 24h, "14:30": written by hand so no locale quirk adds "h" or AM/PM. */
export function formatTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const weekdayDay = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  day: "numeric",
  month: "short",
})
const weekdayDayYear = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
})

/** "qua., 2 de dez.", with the year only when it is not the current one. */
function formatWeekdayDate(date: Date, now: Date): string {
  return (
    date.getFullYear() === now.getFullYear() ? weekdayDay : weekdayDayYear
  ).format(date)
}

/** The day heading of a group: "Hoje", "Ontem", else "qua., 2 de dez.". */
export function dayLabel(date: Date, now: Date): string {
  if (isSameDay(date, now)) return "Hoje"
  if (isSameDay(date, addDays(now, -1))) return "Ontem"
  return formatWeekdayDate(date, now)
}
