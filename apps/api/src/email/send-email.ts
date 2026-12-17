import { appendFile, mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"

import { Resend } from "resend"

import { getEnv } from "../env"

let client: Resend | undefined

function getClient(apiKey: string) {
  client ??= new Resend(apiKey)
  return client
}

async function sendEmail({
  to,
  subject,
  html,
  text,
}: {
  to: string
  subject: string
  html: string
  text: string
}): Promise<void> {
  const apiKey = getEnv().RESEND_API_KEY
  if (!apiKey) {
    console.error("[email] RESEND_API_KEY is not set")
    throw new Error("Could not send the email")
  }

  const { error } = await getClient(apiKey).emails.send({
    from: getEnv().EMAIL_FROM,
    to,
    subject,
    html,
    text,
  })

  if (error) {
    // Provider details stay in the log; callers only see a generic failure.
    console.error(`[email] Resend error ${error.name}: ${error.message}`)
    throw new Error("Could not send the email")
  }
}

/** Repo root `.dev/emails.log`, followed by `bun run dev:emails`. */
const DEV_EMAIL_LOG = fileURLToPath(
  new URL("../../../../.dev/emails.log", import.meta.url)
)

/** One line per header, so a name with a line break can't forge an entry. */
function line(value: string) {
  return value.replace(/[\r\n]+/g, " ")
}

/** Readable block for one fake email, as appended to the dev log. */
export function formatEmailLog(
  message: { to: string; subject: string; text: string },
  date = new Date()
) {
  const rule = "=".repeat(72)
  return `${rule}\n${date.toISOString()}\nTo: ${line(message.to)}\nSubject: ${line(message.subject)}\n\n${message.text.trim()}\n${rule}\n\n`
}

async function appendDevEmailLog(message: {
  to: string
  subject: string
  text: string
}) {
  try {
    // Owner-only: the log holds sign-in codes and invite links.
    await mkdir(dirname(DEV_EMAIL_LOG), { recursive: true, mode: 0o700 })
    await appendFile(DEV_EMAIL_LOG, formatEmailLog(message), { mode: 0o600 })
  } catch (error) {
    console.error("[email] Could not write the dev email log", error)
  }
}

/**
 * Sends through Resend, or prints the message when `EMAIL_DELIVERY` is
 * `console` (the env schema never allows that in production), so the API log
 * stands in for the inbox during development.
 */
export async function deliverEmail(
  message: { to: string; subject: string; html: string; text: string },
  consoleLine: string
): Promise<void> {
  if (getEnv().EMAIL_DELIVERY === "console") {
    console.info(`[email] ${message.to} · ${message.subject} · ${consoleLine}`)
    // Tests print to the console only; they must not create files.
    if (getEnv().NODE_ENV !== "test") await appendDevEmailLog(message)
    return
  }

  await sendEmail(message)
}
