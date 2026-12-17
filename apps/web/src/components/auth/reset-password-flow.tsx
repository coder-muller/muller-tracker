import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { getRouteApi, Link } from "@tanstack/react-router"
import { useForm } from "react-hook-form"
import type { z } from "zod"

import { buttonVariants } from "@workspace/ui/components/button"
import { FieldGroup } from "@workspace/ui/components/field"
import { cn } from "@workspace/ui/lib/utils"

import { AuthLink } from "@/components/auth/auth-link"
import { AuthEmail } from "@/components/auth/auth-shell"
import { AuthStage } from "@/components/auth/auth-stage"
import { CodeEntry } from "@/components/auth/code-entry"
import { PasswordChecklist } from "@/components/auth/password-checklist"
import { runResend } from "@/components/auth/run-resend"
import type { StepDirection } from "@/components/auth/step-transition"
import { SubmitButton } from "@/components/auth/submit-button"
import { TextField } from "@/components/auth/text-field"
import { useFocusFirstField } from "@/components/auth/use-focus-first-field"
import { authClient } from "@/lib/auth/client"
import { newPasswordStepSchema } from "@/lib/auth/credential-schemas"
import { authErrorMessage, NETWORK_ERROR } from "@/lib/auth/error-messages"

type Step = "code" | "password" | "done"

const authRoute = getRouteApi("/_auth")

/** The route guarantees an email; without one there is nothing to reset. */
export function ResetPasswordFlow() {
  const { email } = authRoute.useSearch()

  return email ? <ResetPasswordSteps email={email} /> : null
}

/**
 * Code first, then the new password. The code is only checked together with
 * the password, so a wrong one sends the user back to the code step with the
 * reason. Resetting does not sign in: it ends at a calm "done" step that
 * leads to sign-in with the email filled.
 */
function ResetPasswordSteps({ email }: { email: string }) {
  const next = authRoute.useSearch({ select: (search) => search.next })
  const [step, setStep] = useState<Step>("code")
  const [direction, setDirection] = useState<StepDirection>(1)
  const [otp, setOtp] = useState("")
  const [codeError, setCodeError] = useState<string | null>(null)

  function go(target: Step, dir: StepDirection) {
    setDirection(dir)
    setStep(target)
  }

  const heading = {
    code: {
      title: "Confira seu e-mail",
      description: (
        <>
          Se houver uma conta com <AuthEmail>{email}</AuthEmail>, você receberá
          um código em instantes.
        </>
      ),
    },
    password: { title: "Crie uma nova senha", description: undefined },
    done: {
      title: "Senha redefinida",
      description: "Entre com a nova senha.",
    },
  }[step]

  return (
    <AuthStage
      stepKey={step}
      direction={direction}
      mark={step === "code" ? "mail" : "logo"}
      title={heading.title}
      description={heading.description}
    >
      {step === "code" ? (
        <div className="flex flex-col items-center gap-5">
          <CodeEntry
            id="reset-code"
            initialError={codeError}
            startCoolingDown={codeError === null}
            showAccepted={false}
            // The code is checked together with the new password.
            submit={async () => ({ error: null })}
            onSuccess={(code) => {
              setOtp(code)
              setCodeError(null)
              go("password", 1)
            }}
            onResend={() =>
              runResend(() =>
                authClient.emailOtp.sendVerificationOtp({
                  email,
                  type: "forget-password",
                })
              )
            }
          />
          <AuthLink to="/forgot-password" search={{ email, next }}>
            Usar outro e-mail
          </AuthLink>
        </div>
      ) : step === "password" ? (
        <PasswordStep
          email={email}
          otp={otp}
          onReset={() => go("done", 1)}
          onCodeRejected={(message) => {
            setOtp("")
            setCodeError(message)
            go("code", -1)
          }}
        />
      ) : (
        <Link
          to="/sign-in"
          search={{ email, next }}
          className={cn(
            buttonVariants({ size: "lg" }),
            "h-11 w-full rounded-lg"
          )}
        >
          Entrar
        </Link>
      )}
    </AuthStage>
  )
}

function PasswordStep({
  email,
  otp,
  onReset,
  onCodeRejected,
}: {
  email: string
  otp: string
  onReset: () => void
  onCodeRejected: (message: string) => void
}) {
  const form = useForm<
    z.input<typeof newPasswordStepSchema>,
    unknown,
    z.output<typeof newPasswordStepSchema>
  >({
    resolver: zodResolver(newPasswordStepSchema),
    defaultValues: { password: "" },
  })
  const { errors, isSubmitting } = form.formState

  useFocusFirstField(() => form.setFocus("password"))

  async function onSubmit({
    password,
  }: z.output<typeof newPasswordStepSchema>) {
    try {
      const { error } = await authClient.emailOtp.resetPassword({
        email,
        otp,
        password,
      })

      if (!error) {
        onReset()
        return
      }

      if (error.code === "INVALID_OTP") {
        onCodeRejected(authErrorMessage(error, "Código incorreto"))
        return
      }

      form.setError("root", {
        message: authErrorMessage(
          error,
          "Não foi possível redefinir a senha. Tente novamente."
        ),
      })
    } catch {
      form.setError("root", { message: NETWORK_ERROR })
    }

    form.setFocus("password")
  }

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      noValidate
      className="flex flex-col gap-4"
    >
      {/* Lets a password manager save the new password for this email. */}
      <input
        type="email"
        name="username"
        autoComplete="username"
        value={email}
        readOnly
        tabIndex={-1}
        aria-hidden
        className="sr-only"
      />

      <FieldGroup className="gap-2">
        <TextField
          id="reset-password"
          hintIds="reset-password-rules"
          label="Nova senha"
          password
          autoComplete="new-password"
          error={errors.password ?? errors.root}
          {...form.register("password")}
        />
        <PasswordChecklist
          id="reset-password-rules"
          control={form.control}
          name="password"
        />
      </FieldGroup>

      {/* No way back to the code: it was accepted, so going back would only
          restart the resend cooldown. A rejected code returns on its own. */}
      <SubmitButton pending={isSubmitting}>Redefinir senha</SubmitButton>
    </form>
  )
}
