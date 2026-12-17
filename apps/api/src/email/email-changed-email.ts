import { APP_NAME, emailPage, escapeHtml, INK, MUTED } from "./layout"

export const EMAIL_CHANGED_SUBJECT = "Seu e-mail foi alterado"

const WARNING =
  "Se não foi você, entre em contato com o suporte e redefina sua senha o quanto antes."

function lead(newEmail: string) {
  return `O e-mail da sua conta no ${APP_NAME} foi alterado para ${newEmail}. A partir de agora, os avisos e códigos chegam lá, e este endereço não recebe mais nada da conta.`
}

export function emailChangedText({ newEmail }: { newEmail: string }) {
  return [APP_NAME, "", "E-mail alterado", lead(newEmail), "", WARNING].join(
    "\n"
  )
}

export function emailChangedHtml({ newEmail }: { newEmail: string }) {
  return emailPage(`      <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;">E-mail alterado</h1>
      <p style="margin:0 0 24px;font-size:14px;line-height:20px;color:${MUTED};">O e-mail da sua conta no ${escapeHtml(APP_NAME)} foi alterado para <strong style="color:${INK};">${escapeHtml(newEmail)}</strong>. A partir de agora, os avisos e códigos chegam lá, e este endereço não recebe mais nada da conta.</p>
      <p style="margin:0 0 24px;font-size:13px;color:${MUTED};">${escapeHtml(WARNING)}</p>`)
}
