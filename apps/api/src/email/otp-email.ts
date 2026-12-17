import { OTP_EXPIRES_IN_SECONDS } from "../auth/constants"
import { APP_NAME, escapeHtml, MONO } from "./layout"

export type OtpEmailType =
  | "email-verification"
  | "sign-in"
  | "forget-password"
  | "change-email"

const COPY: Record<
  OtpEmailType,
  { subject: string; heading: string; description: string }
> = {
  "email-verification": {
    subject: "Seu código de verificação",
    heading: "Confirme seu e-mail",
    description: `Use o código abaixo para confirmar seu e-mail no ${APP_NAME}.`,
  },
  "sign-in": {
    subject: "Seu código para entrar",
    heading: `Entre no ${APP_NAME}`,
    description: "Use o código abaixo para entrar na sua conta.",
  },
  "forget-password": {
    subject: "Redefina sua senha",
    heading: "Redefinir senha",
    description: "Use o código abaixo para definir uma nova senha.",
  },
  // Sent to the NEW address, so it proves the person owns it.
  "change-email": {
    subject: "Confirme seu novo e-mail",
    heading: "Confirme seu novo e-mail",
    description: `Use o código abaixo para trocar o e-mail da sua conta no ${APP_NAME} por este endereço.`,
  },
}

const EXPIRES = `O código expira em ${Math.round(OTP_EXPIRES_IN_SECONDS / 60)} minutos.`
// Same copy whether or not an account exists, so the email never confirms it.
const IGNORE = "Se você não pediu este código, ignore este e-mail."

const INK = "#000000"
const MUTED = "#595959"
const HAIRLINE = "#e5e5e5"
const CODE_BOX = "#f5f5f5"
const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

export function otpEmailSubject(type: OtpEmailType) {
  return COPY[type].subject
}

export function otpEmailText({
  otp,
  type,
}: {
  otp: string
  type: OtpEmailType
}) {
  const { heading, description } = COPY[type]
  return [
    APP_NAME,
    "",
    heading,
    description,
    "",
    `Seu código: ${otp}`,
    "",
    EXPIRES,
    IGNORE,
  ].join("\n")
}

export function otpEmailHtml({
  otp,
  type,
}: {
  otp: string
  type: OtpEmailType
}) {
  const { heading, description } = COPY[type]
  // The code is escaped even though better-auth only generates digits.
  return `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#ffffff;font-family:${FONT};color:${INK};">
    <div style="max-width:420px;margin:0 auto;">
      <p style="margin:0 0 24px;font-size:14px;font-weight:600;">${escapeHtml(APP_NAME)}</p>
      <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;">${escapeHtml(heading)}</h1>
      <p style="margin:0 0 24px;font-size:14px;line-height:20px;color:${MUTED};">${escapeHtml(description)}</p>
      <p style="margin:0 0 24px;padding:16px;background:${CODE_BOX};border-radius:10px;text-align:center;font-family:${MONO};font-size:28px;font-weight:600;letter-spacing:6px;">${escapeHtml(otp)}</p>
      <p style="margin:0 0 4px;font-size:13px;color:${MUTED};">${EXPIRES}</p>
      <p style="margin:0 0 24px;font-size:13px;color:${MUTED};">${IGNORE}</p>
      <hr style="border:0;border-top:1px solid ${HAIRLINE};margin:0 0 16px;" />
      <p style="margin:0;font-size:12px;color:${MUTED};">Este e-mail foi enviado automaticamente; não é preciso responder.</p>
    </div>
  </body>
</html>`
}
