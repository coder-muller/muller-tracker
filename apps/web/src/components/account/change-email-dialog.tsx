import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { LazyMotion, domAnimation } from "motion/react"
import { useForm } from "react-hook-form"
import type { z } from "zod"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { ChangeEmailProgress } from "@/components/account/change-email-progress"
import { toAuthResult } from "@/components/account/auth-result"
import { newEmailSchema } from "@/components/account/schemas"
import { CodeEntry } from "@/components/auth/code-entry"
import { runResend, type ResendOutcome } from "@/components/auth/run-resend"
import { SubmitButton } from "@/components/auth/submit-button"
import {
  AnimatedHeight,
  StepTransition,
  type StepDirection,
} from "@/components/auth/step-transition"
import { FormError, TextField } from "@/components/auth/text-field"
import { useFocusFirstField } from "@/components/auth/use-focus-first-field"
import {
  useChangeEmail,
  useRequestEmailChange,
  useSendCurrentEmailCode,
} from "@/lib/account/mutations"
import { apiErrorMessage, isApiError } from "@/lib/api"
import { NETWORK_ERROR } from "@/lib/auth/error-messages"
import { toast } from "@/lib/toast"

/**
 * Four panes, three stages: "send" and "code" are both stage 1 (confirm the
 * current address), "email" is stage 2 and "verify" is stage 3.
 */
type Step = "send" | "code" | "email" | "verify"

const STAGE: Record<Step, 1 | 2 | 3> = { send: 1, code: 1, email: 2, verify: 3 }

const REJECTED_CODE = "Código incorreto ou expirado. Peça um novo."
const SPENT_CODE =
  "Para continuar, confirme o e-mail atual de novo. Enviamos um novo código."

function Email({ children }: { children: string }) {
  return (
    <strong className="font-medium [overflow-wrap:anywhere] text-foreground">
      {children}
    </strong>
  )
}

export function ChangeEmailDialog({
  open,
  onOpenChange,
  currentEmail,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentEmail: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <LazyMotion features={domAnimation} strict>
          <ChangeEmailBody
            currentEmail={currentEmail}
            close={() => onOpenChange(false)}
          />
        </LazyMotion>
      </DialogContent>
    </Dialog>
  )
}

function ChangeEmailBody({
  currentEmail,
  close,
}: {
  currentEmail: string
  close: () => void
}) {
  const [step, setStep] = useState<Step>("send")
  const [direction, setDirection] = useState<StepDirection>(1)
  // Kept in memory only: the server checks it together with the new address.
  const [currentCode, setCurrentCode] = useState("")
  const [newEmail, setNewEmail] = useState("")
  const [codeError, setCodeError] = useState<string | null>(null)
  // The server spends the current-address code on the first request to the new
  // address, so a second request needs a fresh one from stage 1.
  const [spent, setSpent] = useState(false)
  const [sendNotice, setSendNotice] = useState<string | null>(null)
  const [coolingDown, setCoolingDown] = useState(true)
  const sendCurrent = useSendCurrentEmailCode()
  const request = useRequestEmailChange()
  const change = useChangeEmail()

  function go(next: Step, dir: StepDirection) {
    setDirection(dir)
    setStep(next)
  }

  /** The first code was refused: back to stage 1 with the reason, field empty. */
  function restartWithRejectedCode() {
    setCurrentCode("")
    setCodeError(REJECTED_CODE)
    setCoolingDown(false)
    go("code", -1)
  }

  /** The current-address code is gone: start stage 1 over, say why. */
  function restartFromScratch() {
    setCurrentCode("")
    setSpent(false)
    setSendNotice(SPENT_CODE)
    go("send", -1)
  }

  async function resendToNewEmail(): Promise<ResendOutcome> {
    if (spent) {
      restartFromScratch()
      return { sent: false, message: SPENT_CODE, rateLimited: false }
    }

    try {
      await request.mutateAsync({ newEmail, otp: currentCode })
      setSpent(true)
      return { sent: true }
    } catch (failure) {
      if (isApiError(failure) && failure.code === "INVALID_OTP") {
        restartWithRejectedCode()
        return { sent: false, message: REJECTED_CODE, rateLimited: false }
      }

      return {
        sent: false,
        message: apiErrorMessage(
          failure,
          "Não foi possível reenviar o código. Tente novamente."
        ),
        rateLimited: isApiError(failure) && failure.status === 429,
      }
    }
  }

  return (
    <>
      <ChangeEmailProgress current={STAGE[step]} />
      <AnimatedHeight>
        <StepTransition stepKey={step} direction={direction}>
          {step === "send" ? (
            <SendStep
              currentEmail={currentEmail}
              notice={sendNotice}
              send={() => sendCurrent.mutateAsync({ email: currentEmail })}
              onSent={() => {
                setCodeError(null)
                setSendNotice(null)
                setSpent(false)
                setCoolingDown(true)
                go("code", 1)
              }}
              close={close}
            />
          ) : step === "code" ? (
            <div className="grid gap-6">
              <DialogHeader>
                <DialogTitle className="text-base">
                  Confirme que é você
                </DialogTitle>
                <DialogDescription className="text-pretty">
                  Enviamos um código de 6 dígitos para{" "}
                  <Email>{currentEmail}</Email>.
                </DialogDescription>
              </DialogHeader>
              <CodeEntry
                id="change-email-current-code"
                // Not checked on its own: the server verifies it with the new
                // address in the next step.
                submit={() => Promise.resolve({ error: null })}
                showAccepted={false}
                startCoolingDown={coolingDown}
                initialError={codeError}
                onSuccess={(code) => {
                  setCurrentCode(code)
                  setCodeError(null)
                  go("email", 1)
                }}
                onResend={() =>
                  runResend(() =>
                    toAuthResult(
                      sendCurrent.mutateAsync({ email: currentEmail })
                    )
                  )
                }
              />
            </div>
          ) : step === "email" ? (
            <NewEmailStep
              currentEmail={currentEmail}
              initialEmail={newEmail}
              sendCode={(email) =>
                request.mutateAsync({ newEmail: email, otp: currentCode })
              }
              onSent={(email) => {
                setNewEmail(email)
                setSpent(true)
                go("verify", 1)
              }}
              onRejected={restartWithRejectedCode}
              back={() => {
                setCodeError(null)
                setCoolingDown(false)
                go("code", -1)
              }}
            />
          ) : (
            <div className="grid gap-6">
              <DialogHeader>
                <DialogTitle className="text-base">
                  Confirme o novo e-mail
                </DialogTitle>
                <DialogDescription className="text-pretty">
                  Enviamos um código de 6 dígitos para <Email>{newEmail}</Email>
                  . Seu e-mail só muda depois de confirmar.
                </DialogDescription>
              </DialogHeader>
              <CodeEntry
                id="change-email-new-code"
                submit={(code) =>
                  toAuthResult(change.mutateAsync({ newEmail, code }))
                }
                onSuccess={() => {
                  close()
                  toast.success("E-mail alterado. Avisamos o endereço antigo.")
                }}
                onResend={resendToNewEmail}
              />
              <DialogFooter className="sm:justify-start">
                <Button
                  type="button"
                  variant="ghost"
                  // Pulled left by its padding so the label lines up with the field.
                  className="-ml-2.5 h-11 rounded-lg sm:h-9"
                  onClick={() =>
                    spent ? restartFromScratch() : go("email", -1)
                  }
                >
                  Usar outro e-mail
                </Button>
              </DialogFooter>
            </div>
          )}
        </StepTransition>
      </AnimatedHeight>
    </>
  )
}

function SendStep({
  currentEmail,
  notice,
  send,
  onSent,
  close,
}: {
  currentEmail: string
  notice: string | null
  send: () => Promise<unknown>
  onSent: () => void
  close: () => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (pending) return

    setPending(true)
    setError(null)

    try {
      await send()
      onSent()
    } catch (failure) {
      setError(
        apiErrorMessage(
          failure,
          "Não foi possível enviar o código. Tente novamente."
        )
      )
      setPending(false)
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      className="grid gap-6"
    >
      <DialogHeader>
        <DialogTitle className="text-base">Confirme que é você</DialogTitle>
        <DialogDescription className="text-pretty">
          Para trocar o e-mail, enviamos um código para{" "}
          <Email>{currentEmail}</Email>.
        </DialogDescription>
      </DialogHeader>

      {notice ? (
        <output className="block text-sm text-pretty text-muted-foreground">
          {notice}
        </output>
      ) : null}
      <FormError error={error ? { message: error } : undefined} />

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-11 rounded-lg sm:h-10"
          onClick={close}
        >
          Cancelar
        </Button>
        <SubmitButton pending={pending} className="sm:h-10 sm:w-auto">
          Enviar código
        </SubmitButton>
      </DialogFooter>
    </form>
  )
}

function NewEmailStep({
  currentEmail,
  initialEmail,
  sendCode,
  onSent,
  onRejected,
  back,
}: {
  currentEmail: string
  initialEmail: string
  sendCode: (email: string) => Promise<unknown>
  onSent: (email: string) => void
  onRejected: () => void
  back: () => void
}) {
  const form = useForm<
    z.input<typeof newEmailSchema>,
    unknown,
    z.output<typeof newEmailSchema>
  >({
    resolver: zodResolver(newEmailSchema),
    defaultValues: { email: initialEmail },
  })
  const { errors, isSubmitting } = form.formState

  useFocusFirstField(() => form.setFocus("email"))

  async function onSubmit({ email }: z.output<typeof newEmailSchema>) {
    if (email === currentEmail.toLowerCase()) {
      form.setError("email", { message: "Este já é o seu e-mail atual" })
      return
    }

    try {
      await sendCode(email)
      onSent(email)
    } catch (failure) {
      if (isApiError(failure) && failure.code === "INVALID_OTP") {
        onRejected()
        return
      }

      form.setError("root", {
        message:
          isApiError(failure) && failure.code === "NETWORK"
            ? NETWORK_ERROR
            : apiErrorMessage(
                failure,
                "Não foi possível enviar o código. Tente novamente."
              ),
      })
    }
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="grid gap-6"
    >
      <DialogHeader>
        <DialogTitle className="text-base">Novo e-mail</DialogTitle>
        <DialogDescription className="text-pretty">
          Enviaremos um código para o endereço novo. Seu e-mail atual continua
          valendo até você confirmar.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <TextField
          id="change-email-new"
          label="Novo e-mail"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="voce@exemplo.com"
          error={errors.email}
          {...form.register("email", {
            onChange: () => form.clearErrors(),
          })}
        />
        <FormError error={errors.root} />
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-11 rounded-lg sm:h-10"
          disabled={isSubmitting}
          onClick={back}
        >
          Voltar
        </Button>
        <SubmitButton pending={isSubmitting} className="sm:h-10 sm:w-auto">
          Enviar código para o novo e-mail
        </SubmitButton>
      </DialogFooter>
    </form>
  )
}
