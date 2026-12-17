import {
  CONFIRMATION_CODE_TTL_MINUTES,
  type ConfirmationAction,
} from "../account/confirmation-code"
import { APP_NAME, emailPage, escapeHtml, MONO, MUTED, SURFACE } from "./layout"

const COPY: Record<
  ConfirmationAction,
  { subject: string; heading: string; description: string }
> = {
  "delete-account": {
    subject: "Seu código para excluir a conta",
    heading: "Excluir a conta",
    description: `Use o código abaixo para confirmar a exclusão da sua conta no ${APP_NAME}. Esta ação não pode ser desfeita.`,
  },
  "delete-workspace": {
    subject: "Seu código para excluir o workspace",
    heading: "Excluir o workspace",
    description:
      "Use o código abaixo para confirmar a exclusão do workspace e de tudo o que há nele. Esta ação não pode ser desfeita.",
  },
  "transfer-ownership": {
    subject: "Seu código para transferir o workspace",
    heading: "Transferir o workspace",
    description:
      "Use o código abaixo para confirmar a transferência do workspace para outro membro.",
  },
  "add-passkey": {
    subject: "Seu código para adicionar um passkey",
    heading: "Confirme para adicionar um passkey",
    description: `Use o código abaixo para confirmar a adição de um passkey à sua conta no ${APP_NAME}. Com ele, qualquer pessoa que tenha esse dispositivo e consiga desbloqueá-lo poderá entrar na conta.`,
  },
  "delete-passkey": {
    subject: "Seu código para remover um passkey",
    heading: "Confirme para remover um passkey",
    description: `Use o código abaixo para confirmar a remoção de um passkey da sua conta no ${APP_NAME}. Ele deixará de funcionar para entrar na conta.`,
  },
  "ban-user": {
    subject: "Seu código para suspender uma conta",
    heading: "Suspender uma conta",
    description: `Use o código abaixo para confirmar a suspensão de uma conta no ${APP_NAME}. A pessoa é desconectada na hora e não consegue entrar enquanto a suspensão durar.`,
  },
  "revoke-user-sessions": {
    subject: "Seu código para encerrar as sessões de uma conta",
    heading: "Encerrar as sessões de uma conta",
    description: `Use o código abaixo para confirmar que todas as sessões de uma conta no ${APP_NAME} serão encerradas. A pessoa precisará entrar de novo em todos os dispositivos.`,
  },
  "remove-user": {
    subject: "Seu código para remover uma conta",
    heading: "Remover uma conta",
    description: `Use o código abaixo para confirmar a remoção de uma conta do ${APP_NAME}. Esta ação não pode ser desfeita.`,
  },
}

const EXPIRES = `O código expira em ${CONFIRMATION_CODE_TTL_MINUTES} minutos e só vale uma vez.`
const IGNORE =
  "Se você não pediu este código, ignore este e-mail e considere trocar sua senha."

export function confirmationEmailSubject(action: ConfirmationAction) {
  return COPY[action].subject
}

export function confirmationEmailText({
  code,
  action,
}: {
  code: string
  action: ConfirmationAction
}) {
  const { heading, description } = COPY[action]
  return [
    APP_NAME,
    "",
    heading,
    description,
    "",
    `Seu código: ${code}`,
    "",
    EXPIRES,
    IGNORE,
  ].join("\n")
}

export function confirmationEmailHtml({
  code,
  action,
}: {
  code: string
  action: ConfirmationAction
}) {
  const { heading, description } = COPY[action]
  return emailPage(`      <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;">${escapeHtml(heading)}</h1>
      <p style="margin:0 0 24px;font-size:14px;line-height:20px;color:${MUTED};">${escapeHtml(description)}</p>
      <p style="margin:0 0 24px;padding:16px;background:${SURFACE};border-radius:10px;text-align:center;font-family:${MONO};font-size:28px;font-weight:600;letter-spacing:6px;">${escapeHtml(code)}</p>
      <p style="margin:0 0 4px;font-size:13px;color:${MUTED};">${escapeHtml(EXPIRES)}</p>
      <p style="margin:0 0 24px;font-size:13px;color:${MUTED};">${escapeHtml(IGNORE)}</p>`)
}
