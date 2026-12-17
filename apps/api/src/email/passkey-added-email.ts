import { sanitizePasskeyName } from "../auth/passkey-name"
import { APP_NAME, emailPage, escapeHtml, INK, MUTED } from "./layout"

export const PASSKEY_ADDED_SUBJECT = "Um passkey foi adicionado à sua conta"

const WARNING =
  "Se não foi você, remova o passkey em Conta e troque sua senha o quanto antes."

/** Brazilian wall-clock time, whatever zone the server runs in. */
const WHEN = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
})

export function formatPasskeyAddedAt(addedAt: Date) {
  return WHEN.format(addedAt)
}

function lead() {
  return `Um passkey foi adicionado à sua conta no ${APP_NAME}. A partir de agora, ele também serve para entrar e para confirmar ações importantes.`
}

export function passkeyAddedText({
  name,
  addedAt,
}: {
  name: string
  addedAt: Date
}) {
  return [
    APP_NAME,
    "",
    "Passkey adicionado",
    lead(),
    "",
    `Nome: ${sanitizePasskeyName(name)}`,
    `Data: ${formatPasskeyAddedAt(addedAt)}`,
    "",
    WARNING,
  ].join("\n")
}

export function passkeyAddedHtml({
  name,
  addedAt,
}: {
  name: string
  addedAt: Date
}) {
  return emailPage(`      <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;">Passkey adicionado</h1>
      <p style="margin:0 0 24px;font-size:14px;line-height:20px;color:${MUTED};">${escapeHtml(lead())}</p>
      <p style="margin:0 0 4px;font-size:14px;line-height:20px;">Nome: <strong style="color:${INK};">${escapeHtml(name)}</strong></p>
      <p style="margin:0 0 24px;font-size:14px;line-height:20px;">Data: <strong style="color:${INK};">${escapeHtml(formatPasskeyAddedAt(addedAt))}</strong></p>
      <p style="margin:0 0 24px;font-size:13px;color:${MUTED};">${escapeHtml(WARNING)}</p>`)
}
