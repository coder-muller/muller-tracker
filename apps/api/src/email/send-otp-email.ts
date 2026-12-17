import {
  otpEmailHtml,
  otpEmailSubject,
  otpEmailText,
  type OtpEmailType,
} from "./otp-email"
import { deliverEmail } from "./send-email"

export async function sendOtpEmail({
  email,
  otp,
  type,
}: {
  email: string
  otp: string
  type: OtpEmailType
}): Promise<void> {
  await deliverEmail(
    {
      to: email,
      subject: otpEmailSubject(type),
      html: otpEmailHtml({ otp, type }),
      text: otpEmailText({ otp, type }),
    },
    `${type} code: ${otp}`
  )
}
