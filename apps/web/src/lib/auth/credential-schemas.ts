import {
  OTP_LENGTH,
  PASSWORD_DIGIT,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_UPPERCASE,
} from "api/auth-constants"
import { z } from "zod"

/**
 * The single source of truth for what a field accepts and what it says when
 * it does not. Limits come from the API's own constants, so the forms never
 * drift from what the server enforces. Forms type themselves with
 * `useForm<z.input<S>, unknown, z.output<S>>`.
 */

const nameSchema = z
  .string("Informe seu nome")
  .trim()
  .min(2, "Informe seu nome")
  .max(64, "O nome deve ter no máximo 64 caracteres")
  .transform((value) => value.replace(/\s+/g, " "))

const emailSchema = z
  .string("Informe seu e-mail")
  .trim()
  .min(1, "Informe seu e-mail")
  .toLowerCase()
  .pipe(z.email("Informe um e-mail válido"))

/** For a new password: the rules the server enforces. */
const newPasswordSchema = z
  .string("Informe uma senha")
  .min(
    PASSWORD_MIN_LENGTH,
    `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres`
  )
  .max(
    PASSWORD_MAX_LENGTH,
    `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres`
  )
  .regex(PASSWORD_UPPERCASE, "A senha deve ter pelo menos uma letra maiúscula")
  .regex(PASSWORD_DIGIT, "A senha deve ter pelo menos um número")

const otpMessage = `Digite os ${OTP_LENGTH} dígitos do código`

const otpSchema = z
  .string(otpMessage)
  .trim()
  .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), otpMessage)

export const emailStepSchema = z.object({ email: emailSchema })

/** The existing password is never judged here, only that it was typed. */
export const signInPasswordSchema = z.object({
  password: z.string("Informe sua senha").min(1, "Informe sua senha"),
})

export const signUpSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: newPasswordSchema,
})

export const codeSchema = z.object({ code: otpSchema })

export const newPasswordStepSchema = z.object({ password: newPasswordSchema })
