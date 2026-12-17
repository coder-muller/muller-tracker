export const PASSKEY_NAME_MAX_LENGTH = 64

// oxlint-disable-next-line no-control-regex -- control characters are exactly what is matched
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/
// oxlint-disable-next-line no-control-regex -- control characters are exactly what is matched
const CONTROL_CHARACTERS_GLOBAL = /[\u0000-\u001F\u007F]/g

/** Whether a passkey name is acceptable: short and free of control characters. */
export function isValidPasskeyName(name: string) {
  return (
    name.length <= PASSKEY_NAME_MAX_LENGTH && !CONTROL_CHARACTERS.test(name)
  )
}

/** Makes a stored name safe for a plain-text email: no control characters, capped. */
export function sanitizePasskeyName(name: string) {
  return name
    .replace(CONTROL_CHARACTERS_GLOBAL, " ")
    .trim()
    .slice(0, PASSKEY_NAME_MAX_LENGTH)
}
