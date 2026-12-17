import type { ConfirmationAction } from "../account/confirmation-code"
import {
  confirmationEmailHtml,
  confirmationEmailSubject,
  confirmationEmailText,
} from "./confirmation-email"
import { deliverEmail } from "./send-email"

export async function sendConfirmationEmail({
  email,
  code,
  action,
}: {
  email: string
  code: string
  action: ConfirmationAction
}): Promise<void> {
  await deliverEmail(
    {
      to: email,
      subject: confirmationEmailSubject(action),
      html: confirmationEmailHtml({ code, action }),
      text: confirmationEmailText({ code, action }),
    },
    `${action} code: ${code}`
  )
}
