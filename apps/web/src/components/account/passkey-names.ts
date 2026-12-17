import { parseUserAgent } from "@/components/account/user-agent"

/** The longest name a passkey can be given (the rename field enforces it). */
export const PASSKEY_NAME_MAX = 64

const FALLBACK_NAME = "Passkey"

/**
 * A name for the passkey about to be created, from the device in hand:
 * "iPhone", "iPad", "MacBook", "Windows", "Android". The person can rename it later.
 */
export function defaultPasskeyName(
  userAgent: string | undefined = typeof navigator === "undefined"
    ? undefined
    : navigator.userAgent,
  touchPoints: number = typeof navigator === "undefined"
    ? 0
    : navigator.maxTouchPoints
): string {
  const agent = userAgent ?? ""

  if (/iPhone|iPod/.test(agent)) return "iPhone"
  if (/iPad/.test(agent)) return "iPad"
  // iPadOS in desktop mode reports a Mac; only a Mac with a touch screen is an iPad.
  if (/Macintosh/.test(agent) && touchPoints > 1) return "iPad"
  if (/Android/.test(agent)) return "Android"
  if (/Windows/.test(agent)) return "Windows"
  if (/CrOS/.test(agent)) return "Chromebook"
  if (/Mac OS X|Macintosh/.test(agent)) return "MacBook"

  const { label } = parseUserAgent(agent)
  return /^(Linux)$/.test(label) ? label : FALLBACK_NAME
}

/**
 * Who keeps the passkey, from its AAGUID (the list at
 * github.com/passkeydeveloper/passkey-authenticator-aaguids). Only the common
 * ones: anything unknown, including the all-zero AAGUID that authenticators
 * send when they hide their make, has no label.
 */
const PROVIDERS: Record<string, string> = {
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "iCloud Keychain",
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
  "adce0002-35bc-c60a-648b-0b25f1f05503": "Chrome no Mac",
  "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
  "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
  "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
  "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
  "53414d53-554e-4700-0000-000000000000": "Samsung Pass",
}

export function passkeyProvider(
  aaguid: string | null | undefined
): string | null {
  if (!aaguid) return null
  return PROVIDERS[aaguid.toLowerCase()] ?? null
}
