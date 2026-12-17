/**
 * Credential limits shared by the auth server and the web forms, so client
 * validation never drifts from what better-auth enforces.
 */
export const OTP_LENGTH = 6
export const OTP_EXPIRES_IN_SECONDS = 600
export const OTP_RESEND_COOLDOWN_SECONDS = 60
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128

/** A new password needs an uppercase letter (any alphabet, so "Á" counts). */
export const PASSWORD_UPPERCASE = /\p{Lu}/u
/** …and a digit. */
export const PASSWORD_DIGIT = /\d/

/** The composition rule on top of the length limits; sign-in never checks it. */
export function isStrongPassword(password: string) {
  return PASSWORD_UPPERCASE.test(password) && PASSWORD_DIGIT.test(password)
}
