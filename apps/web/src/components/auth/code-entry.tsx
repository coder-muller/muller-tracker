import { useEffect, useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import type { z } from "zod"
import { OTP_LENGTH } from "api/auth-constants"

import { Field, FieldLabel } from "@workspace/ui/components/field"

import { OtpCodeField } from "@/components/auth/otp-code-field"
import { OtpStatus } from "@/components/auth/otp-status"
import { ResendCodeButton } from "@/components/auth/resend-code-button"
import type { ResendOutcome } from "@/components/auth/run-resend"
import { useFocusFirstField } from "@/components/auth/use-focus-first-field"
import { codeSchema } from "@/lib/auth/credential-schemas"
import { authErrorMessage, NETWORK_ERROR } from "@/lib/auth/error-messages"

type CodeError = { code?: string; status?: number }

const VERIFY_FALLBACK = "Não foi possível verificar o código. Tente novamente."

/**
 * Six-digit code, submitted on the last digit (typed or pasted). A rejected
 * code shakes the slots once, clears them, shows the reason and takes focus
 * back. An accepted one shows a calm "confirmed" line while the caller moves
 * on. Anything else that fails (network, rate limit) is a form-level error:
 * no shake, because the code itself was not at fault.
 */
export function CodeEntry({
  id,
  submit,
  onSuccess,
  onResend,
  startCoolingDown = true,
  showAccepted = true,
  initialError = null,
}: {
  id: string
  submit: (code: string) => Promise<{ error: CodeError | null }>
  /** Runs once the code is accepted; the field stays locked until it ends. */
  onSuccess: (code: string) => void | Promise<void>
  onResend: () => Promise<ResendOutcome>
  startCoolingDown?: boolean
  /** Off when "accepted" would be a promise (the code is checked later). */
  showAccepted?: boolean
  /** A reason carried over from a previous attempt, shown on arrival. */
  initialError?: string | null
}) {
  const [accepted, setAccepted] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const form = useForm<
    z.input<typeof codeSchema>,
    unknown,
    z.output<typeof codeSchema>
  >({
    resolver: zodResolver(codeSchema),
    defaultValues: { code: "" },
    // Partial codes are never "invalid": only a full code is judged.
    reValidateMode: "onSubmit",
  })
  const { errors, isSubmitting } = form.formState
  const statusId = `${id}-status`

  useFocusFirstField(() => form.setFocus("code"))

  useEffect(() => {
    if (initialError) form.setError("code", { message: initialError })
  }, [form, initialError])

  // Focus returns once the field is enabled again (disabled inputs drop it).
  useEffect(() => {
    if (!isSubmitting && (errors.code || errors.root)) form.setFocus("code")
  }, [form, isSubmitting, errors.code, errors.root])

  async function onSubmit({ code }: z.output<typeof codeSchema>) {
    setNotice(null)

    let failure: { message: string; rejected: boolean } | null = null

    try {
      const { error } = await submit(code)

      if (error) {
        failure = {
          message: authErrorMessage(error, VERIFY_FALLBACK),
          rejected: error.code === "INVALID_OTP",
        }
      }
    } catch {
      failure = { message: NETWORK_ERROR, rejected: false }
    }

    if (!failure) {
      setAccepted(true)
      try {
        await onSuccess(code)
        return
      } catch {
        // The code was accepted but moving on failed: unlock so it can retry.
        setAccepted(false)
        failure = { message: NETWORK_ERROR, rejected: false }
      }
    }

    form.setValue("code", "")
    form.setError(failure.rejected ? "code" : "root", {
      message: failure.message,
    })
  }

  async function handleResend() {
    const outcome = await onResend()

    form.clearErrors()
    form.setValue("code", "")

    if (outcome.sent) {
      setNotice("Enviamos um novo código.")
      form.setFocus("code")
    } else {
      form.setError("root", { message: outcome.message })
    }

    return outcome
  }

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      noValidate
      className="flex flex-col items-center gap-4"
    >
      <Field data-invalid={errors.code ? true : undefined} className="gap-3">
        <FieldLabel htmlFor={id} className="sr-only">
          Código de {OTP_LENGTH} dígitos
        </FieldLabel>
        <Controller
          control={form.control}
          name="code"
          render={({ field }) => (
            <OtpCodeField
              id={id}
              inputRef={field.ref}
              value={field.value}
              disabled={isSubmitting || accepted}
              invalid={Boolean(errors.code)}
              aria-describedby={statusId}
              onBlur={field.onBlur}
              onChange={(value) => {
                field.onChange(value)
                setNotice(null)
                if (errors.code || errors.root) form.clearErrors()
              }}
              onComplete={() => void form.handleSubmit(onSubmit)()}
            />
          )}
        />
        <OtpStatus
          id={statusId}
          pending={isSubmitting && !accepted}
          accepted={accepted && showAccepted}
          notice={notice}
          error={errors.code ?? errors.root}
        />
      </Field>
      <ResendCodeButton
        onResend={handleResend}
        startCoolingDown={startCoolingDown}
        // A resend mid-verification would wipe the code being checked.
        disabled={isSubmitting || accepted}
      />
    </form>
  )
}
