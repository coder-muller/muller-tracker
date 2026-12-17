import { z } from "zod"

import {
  emailStepSchema,
  newPasswordStepSchema,
} from "@/lib/auth/credential-schemas"

export const nameFormSchema = z.object({
  name: z
    .string("Informe seu nome")
    .trim()
    .min(2, "Informe seu nome")
    .max(64, "O nome deve ter no máximo 64 caracteres")
    .transform((value) => value.replace(/\s+/g, " ")),
})

export const newEmailSchema = emailStepSchema

export const changePasswordSchema = z.object({
  currentPassword: z
    .string("Informe a senha atual")
    .min(1, "Informe a senha atual"),
  newPassword: newPasswordStepSchema.shape.password,
  revokeOtherSessions: z.boolean(),
})
