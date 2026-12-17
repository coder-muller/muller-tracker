import { getEnv } from "../env"
import {
  invitationEmailHtml,
  invitationEmailSubject,
  invitationEmailText,
  invitationUrl,
  type InvitationEmailInput,
} from "./invitation-email"
import { deliverEmail } from "./send-email"

export async function sendInvitationEmail({
  invitationId,
  email,
  ...details
}: Omit<InvitationEmailInput, "url"> & {
  invitationId: string
  email: string
}): Promise<void> {
  const input = {
    ...details,
    url: invitationUrl(getEnv().BETTER_AUTH_URL, invitationId),
  }

  await deliverEmail(
    {
      to: email,
      subject: invitationEmailSubject(input),
      html: invitationEmailHtml(input),
      text: invitationEmailText(input),
    },
    `invitation link: ${input.url}`
  )
}
