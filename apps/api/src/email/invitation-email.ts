import {
  INVITATION_EXPIRES_IN_DAYS,
  type AccessPresetKey,
} from "../workspaces/shared"
import { APP_NAME, escapeHtml, emailPage, HAIRLINE, INK, MUTED } from "./layout"

export type InvitationEmailInput = {
  inviterName: string
  workspaceName: string
  /** What the person gets on accepting. */
  preset: AccessPresetKey
  url: string
  expiresAt: Date
}

const TIME_ZONE = "America/Sao_Paulo"

/** "9 de dezembro de 2026 às 14:30", in the time zone the product is used in. */
export function formatExpiry(date: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: TIME_ZONE,
  }).format(date)
}

/** The link in the email: the web app's own page, never an API route. */
export function invitationUrl(baseUrl: string, invitationId: string) {
  return `${new URL(baseUrl).origin}/invite/${encodeURIComponent(invitationId)}`
}

export function invitationEmailSubject({
  inviterName,
  workspaceName,
}: Pick<InvitationEmailInput, "inviterName" | "workspaceName">) {
  return `${inviterName} convidou você para ${workspaceName} no ${APP_NAME}`
}

const ACCESS_PHRASE: Record<AccessPresetKey, string> = {
  basic: "acesso básico",
  full: "acesso total",
}

const IGNORE = "Se você não esperava este convite, ignore este e-mail."

function expiryLine(expiresAt: Date) {
  return `O convite vale por ${INVITATION_EXPIRES_IN_DAYS} dias e expira em ${formatExpiry(expiresAt)}.`
}

export function invitationEmailText(input: InvitationEmailInput) {
  return [
    APP_NAME,
    "",
    `${input.inviterName} convidou você para o workspace ${input.workspaceName}.`,
    `Você entra com ${ACCESS_PHRASE[input.preset]}.`,
    "",
    `Aceite o convite: ${input.url}`,
    "",
    expiryLine(input.expiresAt),
    IGNORE,
  ].join("\n")
}

export function invitationEmailHtml(input: InvitationEmailInput) {
  const url = escapeHtml(input.url)
  return emailPage(`      <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;">Você foi convidado</h1>
      <p style="margin:0 0 24px;font-size:14px;line-height:20px;color:${MUTED};"><strong style="color:${INK};">${escapeHtml(input.inviterName)}</strong> convidou você para o workspace <strong style="color:${INK};">${escapeHtml(input.workspaceName)}</strong> no ${escapeHtml(APP_NAME)}.</p>
      <p style="margin:0 0 24px;font-size:14px;color:${MUTED};">Você entra com <strong style="color:${INK};">${escapeHtml(ACCESS_PHRASE[input.preset])}</strong>.</p>
      <p style="margin:0 0 24px;"><a href="${url}" style="display:inline-block;padding:10px 16px;background:${INK};color:#ffffff;border-radius:10px;font-size:14px;font-weight:500;text-decoration:none;">Aceitar convite</a></p>
      <p style="margin:0 0 4px;font-size:13px;color:${MUTED};">${escapeHtml(expiryLine(input.expiresAt))}</p>
      <p style="margin:0 0 24px;font-size:13px;color:${MUTED};">${escapeHtml(IGNORE)}</p>
      <p style="margin:0 0 24px;font-size:12px;color:${MUTED};word-break:break-all;">Se o botão não funcionar, copie este link: <span style="border-bottom:1px solid ${HAIRLINE};">${url}</span></p>`)
}
