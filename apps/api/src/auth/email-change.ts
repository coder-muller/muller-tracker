import { APIError, getSessionFromCtx } from "better-auth/api"

import { sendEmailChangedEmail } from "../email/send-email-changed-email"

export const CHANGE_EMAIL_PATH = "/email-otp/change-email"

/** The address the account had before the change, keyed by its request. */
const previous = new WeakMap<Request, string>()

type HookContext = Parameters<typeof getSessionFromCtx>[0]

/** Remembers the current address; once changed, the session only has the new one. */
export async function rememberCurrentEmail(ctx: HookContext) {
  if (!ctx.request) return
  const current = await getSessionFromCtx(ctx)
  if (current) previous.set(ctx.request, current.user.email)
}

/**
 * After a successful change, tells the OLD address (someone who got into the
 * account would otherwise move it silently). Sending never fails the change:
 * the address is already updated, and a rejection is logged.
 */
export async function notifyOldEmail(
  ctx: HookContext & { context: { returned?: unknown } }
) {
  if (!ctx.request) return
  const oldEmail = previous.get(ctx.request)
  if (!oldEmail) return
  previous.delete(ctx.request)

  if (ctx.context.returned instanceof APIError) return

  const body: unknown = ctx.body
  const newEmail =
    body && typeof body === "object" && "newEmail" in body
      ? body.newEmail
      : undefined
  if (typeof newEmail !== "string") return

  try {
    await sendEmailChangedEmail({
      oldEmail,
      newEmail: newEmail.trim().toLowerCase(),
    })
  } catch (error) {
    console.error("[auth] could not send the email-changed notice", error)
  }
}
