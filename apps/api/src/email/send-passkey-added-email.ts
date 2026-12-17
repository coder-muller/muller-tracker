import {
  PASSKEY_ADDED_SUBJECT,
  passkeyAddedHtml,
  passkeyAddedText,
} from "./passkey-added-email"
import { deliverEmail } from "./send-email"

/** Tells the account's address that a passkey was added to it. */
export async function sendPasskeyAddedEmail({
  email,
  name,
  addedAt,
}: {
  email: string
  name: string
  addedAt: Date
}): Promise<void> {
  await deliverEmail(
    {
      to: email,
      subject: PASSKEY_ADDED_SUBJECT,
      html: passkeyAddedHtml({ name, addedAt }),
      text: passkeyAddedText({ name, addedAt }),
    },
    `passkey added notice: ${name}`
  )
}
