import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "api/auth-constants"

/** The server's error codes, in pt-BR. Anything else uses the caller's text. */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos",
  BANNED_USER: "Esta conta está suspensa",
  USER_ALREADY_EXISTS: "Já existe uma conta com este e-mail",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este e-mail",
  INVALID_OTP: "Código inválido ou expirado. Peça um novo código.",
  INVALID_EMAIL: "Informe um e-mail válido",
  PASSWORD_TOO_SHORT: `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres`,
  PASSWORD_TOO_WEAK: "A senha deve ter uma letra maiúscula e um número",
  PASSWORD_TOO_LONG: `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres`,
}

export const RATE_LIMIT_MESSAGE =
  "Muitas tentativas. Aguarde um instante e tente de novo."

export const NETWORK_ERROR = "Não foi possível conectar. Tente novamente."

type AuthError = { code?: string; status?: number }

/** Maps a better-auth client error to pt-BR copy. */
export function authErrorMessage(error: AuthError, fallback: string): string {
  if (error.code && Object.hasOwn(MESSAGES, error.code)) {
    return MESSAGES[error.code] ?? fallback
  }

  if (error.status === 429) {
    return RATE_LIMIT_MESSAGE
  }

  return fallback
}
