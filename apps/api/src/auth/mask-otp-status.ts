const AUTH_BASE_PATH = "/api/auth"

/** Code routes whose failures must all look alike, body and status. */
export const OTP_ROUTES = new Set([
  "/sign-in/email-otp",
  "/email-otp/reset-password",
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
])

/**
 * The after-hook rewrites "too many attempts" to INVALID_OTP, but better-auth
 * keeps the endpoint's original status (403). A code is only stored for real
 * accounts, so a 403 after a few guesses would still reveal that the email
 * has one. Every rejected code answers 400 instead.
 */
export async function maskOtpStatus(
  pathname: string,
  response: Response
): Promise<Response> {
  if (response.status !== 403) return response
  if (!OTP_ROUTES.has(pathname.slice(AUTH_BASE_PATH.length))) return response

  const body = await response.clone().text()
  let parsed: unknown

  try {
    parsed = JSON.parse(body)
  } catch {
    return response
  }

  const masked =
    typeof parsed === "object" &&
    parsed !== null &&
    "code" in parsed &&
    parsed.code === "INVALID_OTP"

  if (!masked) return response

  return new Response(body, { status: 400, headers: response.headers })
}
