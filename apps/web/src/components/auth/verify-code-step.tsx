import type { ReactNode } from "react"
import { OTP_LENGTH } from "api/auth-constants"

import { AuthEmail } from "@/components/auth/auth-shell"
import { CodeEntry } from "@/components/auth/code-entry"
import { runResend } from "@/components/auth/run-resend"
import { useFinishSignIn } from "@/components/auth/use-finish-sign-in"
import { authClient } from "@/lib/auth/client"

/** Heading of the "check your e-mail" step that confirms an account. */
export function verifyHeading(email: string) {
  return {
    title: "Confira seu e-mail",
    description: (
      <>
        Enviamos um código de {OTP_LENGTH} dígitos para{" "}
        <AuthEmail>{email}</AuthEmail>.
      </>
    ),
  }
}

/**
 * The code that confirms the e-mail. Verifying also signs the user in
 * (the server does it), so the password never needs to travel with it.
 */
export function VerifyCodeStep({
  email,
  footer,
}: {
  email: string
  /** The way out, e.g. "Usar outro e-mail". */
  footer: ReactNode
}) {
  const finish = useFinishSignIn()

  return (
    <div className="flex flex-col items-center gap-5">
      <CodeEntry
        id="verify-email-code"
        submit={(otp) => authClient.emailOtp.verifyEmail({ email, otp })}
        onSuccess={finish}
        onResend={() =>
          runResend(() =>
            authClient.emailOtp.sendVerificationOtp({
              email,
              type: "email-verification",
            })
          )
        }
      />

      <div className="flex flex-col items-center gap-1.5 text-center">
        <p className="text-xs text-muted-foreground">
          Não chegou? Veja também a caixa de spam.
        </p>
        {footer}
      </div>
    </div>
  )
}
