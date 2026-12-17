export type DeviceInfo = {
  /** "Safari no macOS", or a neutral fallback when nothing is recognised. */
  label: string
  kind: "mobile" | "desktop"
}

// Order matters: Edge, Opera and Chrome on iOS all also say "Chrome"/"Safari".
const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/\bCriOS\/|\bChrome\//, "Chrome"],
  [/\bSafari\//, "Safari"],
]

// iPhone/iPad before macOS: iPadOS can say "like Mac OS X".
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPod/, "iOS"],
  [/iPad/, "iPadOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Linux|X11/, "Linux"],
]

const UNKNOWN = "Dispositivo desconhecido"

/** A small, local read of a user agent: browser and system, nothing more. */
export function parseUserAgent(
  userAgent: string | null | undefined
): DeviceInfo {
  const agent = userAgent?.trim()
  if (!agent) return { label: UNKNOWN, kind: "desktop" }

  const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1]
  const system = SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1]
  const kind = /iPhone|iPod|iPad|Android|Mobile/.test(agent)
    ? "mobile"
    : "desktop"

  if (browser && system) return { label: `${browser} no ${system}`, kind }
  if (browser) return { label: browser, kind }
  if (system) return { label: system, kind }

  return { label: UNKNOWN, kind }
}

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

function toDate(value: Date | string | number) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDateTime(value: Date | string | number): string {
  const date = toDate(value)
  return date ? dateTime.format(date) : "-"
}
