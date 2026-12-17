import {
  EMAIL_CHANGED_SUBJECT,
  emailChangedHtml,
  emailChangedText,
} from "./email-changed-email"
import { deliverEmail } from "./send-email"

/** Tells the OLD address that the account moved to `newEmail`. */
export async function sendEmailChangedEmail({
  oldEmail,
  newEmail,
}: {
  oldEmail: string
  newEmail: string
}): Promise<void> {
  await deliverEmail(
    {
      to: oldEmail,
      subject: EMAIL_CHANGED_SUBJECT,
      html: emailChangedHtml({ newEmail }),
      text: emailChangedText({ newEmail }),
    },
    `email changed notice -> ${newEmail}`
  )
}
