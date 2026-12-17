import { getDb } from "../db"
import { lockBucket, recordSends, refundSends, sendTimes } from "../send-events"

/** Code emails one address can receive per window and type, whoever asks. */
const OTP_EMAILS_PER_ADDRESS = 5
const OTP_EMAIL_WINDOW_MS = 60 * 60 * 1000

/**
 * One bucket per address and code type, so rotating IPs cannot get around the
 * cap. The types stay apart on purpose: anyone can ask for sign-in and reset
 * codes for any address, and must not be able to use up the budget of the
 * change-email codes, which need a session. Email-verification codes are
 * reachable anonymously by design (sign-up and unverified sign-in use them),
 * so their budget is shared with anonymous callers.
 */
export function otpSendBucket(email: string, type: string) {
  return `otp:${type}:${email.trim().toLowerCase()}`
}

/**
 * Sends a code email unless the address already received its quota. Over the
 * quota nothing is sent and nothing is thrown: the endpoints answer the same
 * either way, so the cap cannot reveal whether the account exists. A failed
 * delivery is refunded so it does not eat the quota.
 */
export async function sendWithinAddressLimit(
  email: string,
  type: string,
  send: () => Promise<void>
) {
  const bucket = otpSendBucket(email, type)
  const now = new Date()

  const ids = await getDb().transaction(async (tx) => {
    await lockBucket(tx, bucket)
    const recent = await sendTimes(
      tx,
      bucket,
      new Date(now.getTime() - OTP_EMAIL_WINDOW_MS)
    )
    if (recent.length >= OTP_EMAILS_PER_ADDRESS) return undefined
    return recordSends(tx, bucket, now)
  })
  if (!ids) {
    // Says why a code never arrived, without writing the address to the log.
    console.warn(
      "[auth] code email skipped: the address hit its hourly cap for this code type"
    )
    return
  }

  try {
    await send()
  } catch (error) {
    await refundSends(getDb(), ids)
    throw error
  }
}
