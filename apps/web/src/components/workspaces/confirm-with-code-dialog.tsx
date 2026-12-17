import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import { IconFingerprint } from "@tabler/icons-react"
import { LazyMotion, domAnimation, m } from "motion/react"
import { CONFIRMATION_CODE_LENGTH } from "api/workspaces-shared"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import { OtpCodeField } from "@/components/auth/otp-code-field"
import { OtpStatus } from "@/components/auth/otp-status"
import { ResendCodeButton } from "@/components/auth/resend-code-button"
import type { ResendOutcome } from "@/components/auth/run-resend"
import {
  AnimatedHeight,
  StepTransition,
  type StepDirection,
} from "@/components/auth/step-transition"
import { apiErrorMessage, isApiError } from "@/lib/api"
import { useConfirmationCode } from "@/lib/account/mutations"
import {
  fetchPasskeyChallenge,
  isPasskeyChallengeStale,
  passkeyErrorKind,
  promptPasskey,
  supportsPasskeys,
  usePasskeys,
  type PasskeyChallenge,
} from "@/lib/auth/passkeys"
import { useSessionUser } from "@/lib/auth/use-session-user"
import { EASE_OUT_STRONG } from "@/lib/motion"
import type {
  ConfirmationAction,
  ConfirmationProof,
} from "@/lib/workspaces/types"

type Step = "intro" | "code" | "follow-up"

const RECENT_CODE_NOTICE = "Enviamos um código há pouco. Use o mais recente."
const PASSKEY_FAILED = "Não foi possível confirmar com o passkey."
const GRANT_EXPIRED =
  "A confirmação expirou. Confirme de novo para adicionar o passkey."
const BUTTON_CLASS = "h-11 rounded-lg sm:h-10"
/** Refetch a prefetched challenge before it goes stale (4 min). */
const CHALLENGE_REFRESH_MS = 3.5 * 60 * 1000

/** The `code` of an error, or of its `cause` (how mutations wrap server errors). */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined
  const record = error as { code?: unknown; cause?: unknown }
  if (typeof record.code === "string") return record.code
  return errorCode(record.cause)
}

export type ConfirmWithCodeDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where focus goes on close when the opener is gone. */
  finalFocus?: () => HTMLElement | null
  /** Which e-mail the server sends: it also scopes the code to this action. */
  action: ConfirmationAction
  /** Names the action and its object: "Excluir o workspace Casa?". */
  title: string
  /** The consequence, in plain words: what is lost and what cannot be undone. */
  description: ReactNode
  /** Verb plus object: "Excluir workspace". */
  confirmLabel: string
  /** Asks to type this name first (a workspace or an account). */
  confirmName?: { expected: string; label?: string }
  /** Variant of the final confirm button. Default `"destructive"`. */
  tone?: "destructive" | "default"
  /**
   * Runs with the proof (the typed code, or the passkey assertion) and the
   * name when the person confirms: send it with the caller's own payload.
   * Throw (e.g. an `ApiError`) to keep the dialog open and show why;
   * `INVALID_CODE` shakes and clears the field. The dialog closes when it
   * resolves, or moves on to `followUp`.
   */
  onConfirm: (input: {
    proof: ConfirmationProof
    confirmName?: string
  }) => Promise<unknown>
  /**
   * A last step shown after `onConfirm` resolves, instead of closing. `run`
   * resolves `true` to close, `false` to stay quietly (the person dismissed
   * a browser prompt); a throw shows its message inline and allows a retry.
   */
  followUp?: {
    title: string
    description: ReactNode
    /** Its primary button, e.g. "Criar passkey". */
    label: string
    run: () => Promise<boolean>
  }
  /** Extra content under the explanation, on the first step (choices, a list). */
  children?: ReactNode
}

/**
 * The one confirmation for destructive actions. It explains the consequence
 * and, when `confirmName` is set, asks for the name. With a passkey the tap
 * is the confirmation: the button carries `confirmLabel` and nothing is
 * e-mailed. Without one (or when it fails and the person asks for another
 * way), "Enviar código" e-mails the 6-digit code, so nothing is sent before
 * the person has decided; the code step is not auto-submitted on the last
 * digit, because the action cannot be undone.
 */
export function ConfirmWithCodeDialog({
  open,
  onOpenChange,
  finalFocus,
  ...rest
}: ConfirmWithCodeDialogProps) {
  const [pending, setPending] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const followRef = useRef<HTMLButtonElement>(null)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // A request in flight cannot be taken back by dismissing the dialog.
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent
        showCloseButton={!pending}
        // The name field comes first when asked for; otherwise the default.
        initialFocus={() => nameRef.current}
        {...(finalFocus ? { finalFocus } : {})}
        className="sm:max-w-md"
      >
        <LazyMotion features={domAnimation} strict>
          <ConfirmBody
            {...rest}
            pending={pending}
            setPending={setPending}
            nameRef={nameRef}
            codeRef={codeRef}
            followRef={followRef}
            close={() => onOpenChange(false)}
          />
        </LazyMotion>
      </DialogContent>
    </Dialog>
  )
}

/** A spinner that takes the icon's place, so the button keeps its width. */
function IconOrSpinner({
  busy,
  children,
}: {
  busy: boolean
  children: ReactNode
}) {
  const fade =
    "absolute inset-0 transition-opacity duration-150 ease-out motion-reduce:transition-none"

  return (
    <span className="relative size-4 shrink-0" aria-hidden>
      <span className={cn(fade, busy && "opacity-0")}>{children}</span>
      <Spinner
        role="presentation"
        aria-hidden
        className={cn(fade, !busy && "opacity-0")}
      />
    </span>
  )
}

/** Label with a spinner laid over it: the button never changes width. */
function BusyLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <>
      <span
        className={cn(
          "transition-opacity duration-150 ease-out motion-reduce:transition-none",
          busy && "opacity-0"
        )}
      >
        {children}
      </span>
      <Spinner
        role="presentation"
        aria-hidden
        className={cn(
          "absolute transition-opacity duration-150 ease-out motion-reduce:transition-none",
          !busy && "opacity-0"
        )}
      />
    </>
  )
}

function ConfirmBody({
  action,
  title,
  description,
  confirmLabel,
  confirmName,
  tone = "destructive",
  onConfirm,
  followUp,
  children,
  pending,
  setPending,
  nameRef,
  codeRef,
  followRef,
  close,
}: Omit<ConfirmWithCodeDialogProps, "open" | "onOpenChange"> & {
  pending: boolean
  setPending: (pending: boolean) => void
  nameRef: RefObject<HTMLInputElement | null>
  codeRef: RefObject<HTMLInputElement | null>
  followRef: RefObject<HTMLButtonElement | null>
  close: () => void
}) {
  const user = useSessionUser()
  const sender = useConfirmationCode()
  const passkeys = usePasskeys()
  const [step, setStep] = useState<Step>("intro")
  const [direction, setDirection] = useState<StepDirection>(1)
  const [code, setCode] = useState("")
  const [name, setName] = useState("")
  const [cooldown, setCooldown] = useState<number | undefined>(undefined)
  const [rejected, setRejected] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [passkeyFailed, setPasskeyFailed] = useState(false)
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const [passkeyMessage, setPasskeyMessage] = useState<string | null>(null)
  const [followError, setFollowError] = useState<string | null>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  // A challenge is single-use and fetched ahead of the tap, so the browser
  // prompt opens inside the gesture (Safari refuses it otherwise).
  const challengeRef = useRef<PasskeyChallenge | null>(null)
  const inflightRef = useRef<Promise<void> | null>(null)

  const passkeyMode = supportsPasskeys() && (passkeys.data?.length ?? 0) > 0
  const sending = sender.isPending
  const nameOk = !confirmName || name.trim() === confirmName.expected.trim()
  const ready = code.length === CONFIRMATION_CODE_LENGTH && !pending
  const confirmVariant = tone === "default" ? "default" : "destructive"

  const prefetchChallenge = useCallback(() => {
    if (inflightRef.current) return
    inflightRef.current = fetchPasskeyChallenge(action)
      .then(
        (challenge) => {
          challengeRef.current = challenge
        },
        () => {
          // The tap fetches again and reports the failure.
        }
      )
      .finally(() => {
        inflightRef.current = null
      })
  }, [action])

  // Keep the challenge fresh while the first step is on screen: a late tap
  // must never wait for the network before the prompt (Safari drops the gesture).
  useEffect(() => {
    if (!passkeyMode || step !== "intro") return undefined

    const current = challengeRef.current
    if (!current || isPasskeyChallengeStale(current)) {
      challengeRef.current = null
      prefetchChallenge()
    }
    const timer = window.setInterval(() => {
      challengeRef.current = null
      prefetchChallenge()
    }, CHALLENGE_REFRESH_MS)

    return () => window.clearInterval(timer)
  }, [passkeyMode, step, prefetchChallenge])

  /** Gives focus back to the button that was tapped, once it is enabled. */
  function focusTapped() {
    requestAnimationFrame(() =>
      (retryRef.current ?? primaryRef.current)?.focus()
    )
  }

  function takeChallenge(): PasskeyChallenge | null {
    const challenge = challengeRef.current
    challengeRef.current = null

    return challenge && !isPasskeyChallengeStale(challenge) ? challenge : null
  }

  function go(next: Step, dir: StepDirection) {
    setDirection(dir)
    setStep(next)
    // Focus follows the step once its pane is on screen.
    requestAnimationFrame(() => {
      if (next === "code") codeRef.current?.focus()
      else if (next === "follow-up") followRef.current?.focus()
      else (nameRef.current ?? primaryRef.current)?.focus()
    })
  }

  async function sendCode() {
    if (!nameOk || sending || pending) return

    setSendError(null)

    try {
      const result = await sender.mutateAsync({ action })
      setCooldown(result.cooldownSeconds)
      setNotice(null)
      setPasskeyFailed(false)
      go("code", 1)
    } catch (failure) {
      // A code sent a moment ago is still valid: carry on with that one.
      if (isApiError(failure) && failure.code === "COOLDOWN") {
        setCooldown(failure.retryAfter)
        setNotice(RECENT_CODE_NOTICE)
        setPasskeyFailed(false)
        go("code", 1)
        return
      }
      setSendError(
        apiErrorMessage(
          failure,
          "Não foi possível enviar o código. Tente novamente."
        )
      )
    }
  }

  async function resend(): Promise<ResendOutcome> {
    try {
      const result = await sender.mutateAsync({ action })
      setError(null)
      setRejected(false)
      setCode("")
      setNotice("Enviamos um novo código.")
      codeRef.current?.focus()
      return { sent: true, cooldownSeconds: result.cooldownSeconds }
    } catch (failure) {
      if (isApiError(failure) && failure.code === "COOLDOWN") {
        setNotice(RECENT_CODE_NOTICE)
        return {
          sent: false,
          rateLimited: true,
          retryAfter: failure.retryAfter,
          message: RECENT_CODE_NOTICE,
        }
      }
      const message = apiErrorMessage(
        failure,
        "Não foi possível reenviar o código. Tente novamente."
      )
      setError(message)
      return { sent: false, rateLimited: false, message }
    }
  }

  /** Done: the follow-up when there is one, otherwise close. */
  function finish() {
    // Reset before closing: the dialog's state outlives it when the caller
    // keeps it mounted, and a stuck `pending` would lock the next opening.
    setPending(false)
    setPasskeyBusy(false)
    if (followUp) {
      setFollowError(null)
      go("follow-up", 1)
    } else {
      close()
    }
  }

  async function confirmWithPasskey() {
    if (!nameOk || pending) return

    setPending(true)
    setPasskeyBusy(true)
    setPasskeyFailed(false)
    setSendError(null)

    let challenge = takeChallenge()
    let passkey: Awaited<ReturnType<typeof promptPasskey>>
    try {
      if (!challenge) {
        // No challenge ready (still loading, stale or never fetched).
        await inflightRef.current
        challenge = takeChallenge() ?? (await fetchPasskeyChallenge(action))
      }
      passkey = await promptPasskey(challenge.options)
    } catch (failure) {
      setPending(false)
      setPasskeyBusy(false)
      if (challenge && passkeyErrorKind(failure) === "cancelled") {
        // Nothing was sent: the same challenge still works for the next tap.
        challengeRef.current = challenge
        focusTapped()
        return
      }
      // The challenge itself was refused (rate limit, ...): say why.
      if (isApiError(failure) && failure.code !== "INVALID_PASSKEY") {
        fail(apiErrorMessage(failure, PASSKEY_FAILED))
        return
      }
      fail()
      return
    }

    try {
      await onConfirm({
        proof: passkey,
        ...(confirmName ? { confirmName: name.trim() } : {}),
      })
      finish()
    } catch (failure) {
      setPending(false)
      setPasskeyBusy(false)
      // The server may have spent the challenge, whatever the reason.
      challengeRef.current = null
      prefetchChallenge()
      if (isApiError(failure) && failure.code === "INVALID_PASSKEY") {
        fail()
        return
      }
      setSendError(
        apiErrorMessage(failure, "Não foi possível concluir. Tente novamente.")
      )
      focusTapped()
    }
  }

  /** The passkey did not work: offer to retry or to use the e-mailed code. */
  function fail(message: string | null = null) {
    challengeRef.current = null
    prefetchChallenge()
    setPasskeyMessage(message)
    setPasskeyFailed(true)
    requestAnimationFrame(() => retryRef.current?.focus())
  }

  async function confirm() {
    if (!ready) return

    setPending(true)
    setError(null)
    setNotice(null)

    try {
      await onConfirm({
        proof: { code },
        ...(confirmName ? { confirmName: name.trim() } : {}),
      })
      finish()
    } catch (failure) {
      const wrongCode = isApiError(failure) && failure.code === "INVALID_CODE"
      setRejected(wrongCode)
      setError(
        apiErrorMessage(failure, "Não foi possível concluir. Tente novamente.")
      )
      if (wrongCode) setCode("")
      setPending(false)
      // The field was disabled while pending; give focus back once enabled.
      requestAnimationFrame(() => codeRef.current?.focus())
    }
  }

  async function runFollowUp() {
    if (!followUp || pending) return

    setPending(true)
    setFollowError(null)

    try {
      const done = await followUp.run()
      setPending(false)
      if (done) close()
    } catch (failure) {
      setPending(false)
      if (errorCode(failure) === "PASSKEY_GRANT_REQUIRED") {
        // The confirmation expired: start over from the first step.
        setSendError(GRANT_EXPIRED)
        setPasskeyFailed(false)
        challengeRef.current = null
        if (passkeyMode) prefetchChallenge()
        go("intro", -1)
        return
      }
      setFollowError(
        apiErrorMessage(failure, "Não foi possível concluir. Tente novamente.")
      )
      requestAnimationFrame(() => followRef.current?.focus())
    }
  }

  function back() {
    setCode("")
    setRejected(false)
    setError(null)
    setNotice(null)
    go("intro", -1)
  }

  const statusId = "confirm-code-status"

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (step === "intro") {
          if (passkeys.isPending) return
          void (passkeyMode ? confirmWithPasskey() : sendCode())
        } else if (step === "code") void confirm()
        else void runFollowUp()
      }}
      className="grid gap-6"
    >
      <AnimatedHeight>
        <StepTransition stepKey={step} direction={direction}>
          {step === "intro" ? (
            <div className="grid gap-5">
              <DialogHeader>
                <DialogTitle className="text-base leading-snug text-balance">
                  {title}
                </DialogTitle>
                <DialogDescription className="text-pretty">
                  {description}
                </DialogDescription>
              </DialogHeader>

              {children}

              {confirmName ? (
                <Field className="gap-1.5">
                  <FieldLabel
                    htmlFor="confirm-name"
                    className="text-xs text-muted-foreground"
                  >
                    {confirmName.label ?? "Digite o nome para confirmar"}
                  </FieldLabel>
                  <Input
                    id="confirm-name"
                    ref={nameRef}
                    value={name}
                    disabled={sending || pending}
                    autoComplete="off"
                    placeholder={confirmName.expected}
                    onChange={(event) => setName(event.target.value)}
                    className="h-11 rounded-lg px-3.5 max-md:text-base"
                  />
                </Field>
              ) : null}

              {passkeyMode && passkeyFailed ? (
                <m.div
                  role="alert"
                  initial={{ opacity: 0 }}
                  animate={{
                    opacity: 1,
                    transition: { duration: 0.18, ease: EASE_OUT_STRONG },
                  }}
                  className="grid gap-3 rounded-lg border bg-muted/40 p-3"
                >
                  <p className="text-sm text-pretty">
                    {passkeyMessage ?? PASSKEY_FAILED}
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      ref={retryRef}
                      type="button"
                      variant="outline"
                      className="h-10 flex-1 rounded-lg sm:h-9"
                      disabled={!nameOk || pending || sending}
                      onClick={() => void confirmWithPasskey()}
                    >
                      Tentar de novo
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="relative h-10 flex-1 rounded-lg sm:h-9"
                      disabled={!nameOk || pending || sending}
                      aria-busy={sending || undefined}
                      onClick={() => void sendCode()}
                    >
                      <BusyLabel busy={sending}>Tentar outro jeito</BusyLabel>
                    </Button>
                  </div>
                </m.div>
              ) : null}

              {sendError ? (
                <p role="alert" className="text-sm text-destructive">
                  {sendError}
                </p>
              ) : null}
            </div>
          ) : step === "code" ? (
            <div className="grid gap-5">
              <DialogHeader>
                <DialogTitle className="text-base leading-snug text-balance">
                  {title}
                </DialogTitle>
                <DialogDescription className="text-pretty">
                  Digite o código de {CONFIRMATION_CODE_LENGTH} dígitos que
                  enviamos para{" "}
                  <strong className="font-medium [overflow-wrap:anywhere] text-foreground">
                    {user?.email ?? "o seu e-mail"}
                  </strong>
                  .
                </DialogDescription>
              </DialogHeader>

              <Field className="gap-3">
                <FieldLabel htmlFor="confirm-code" className="sr-only">
                  Código de {CONFIRMATION_CODE_LENGTH} dígitos
                </FieldLabel>
                <OtpCodeField
                  id="confirm-code"
                  inputRef={codeRef}
                  value={code}
                  disabled={pending}
                  invalid={rejected}
                  aria-describedby={statusId}
                  onChange={(next) => {
                    setCode(next)
                    setRejected(false)
                    setError(null)
                    setNotice(null)
                  }}
                />
                <OtpStatus
                  id={statusId}
                  notice={notice}
                  error={error ? { message: error } : undefined}
                />
                <div className="flex justify-center">
                  <ResendCodeButton
                    onResend={resend}
                    initialSeconds={cooldown}
                    disabled={pending}
                  />
                </div>
              </Field>
            </div>
          ) : followUp ? (
            <div className="grid gap-5">
              <DialogHeader>
                <DialogTitle className="text-base leading-snug text-balance">
                  {followUp.title}
                </DialogTitle>
                <DialogDescription className="text-pretty">
                  {followUp.description}
                </DialogDescription>
              </DialogHeader>

              {followError ? (
                <p role="alert" className="text-sm text-destructive">
                  {followError}
                </p>
              ) : null}
            </div>
          ) : null}
        </StepTransition>
      </AnimatedHeight>

      {step === "intro" && passkeyMode && !passkeyFailed ? (
        <DialogFooter className="flex-col sm:flex-row sm:flex-wrap">
          <Button
            key="passkey"
            ref={primaryRef}
            type="submit"
            variant={confirmVariant}
            size="lg"
            className={cn(BUTTON_CLASS, "order-1 sm:order-2")}
            disabled={!nameOk || pending || sending}
            aria-busy={passkeyBusy || undefined}
          >
            <IconOrSpinner busy={passkeyBusy}>
              <IconFingerprint className="size-4" />
            </IconOrSpinner>
            {confirmLabel}
          </Button>
          <Button
            key="use-code"
            type="button"
            variant="ghost"
            size="lg"
            className={cn(
              BUTTON_CLASS,
              "relative order-2 text-muted-foreground sm:order-3 sm:basis-full"
            )}
            disabled={!nameOk || pending || sending}
            aria-busy={sending || undefined}
            onClick={() => void sendCode()}
          >
            <BusyLabel busy={sending}>Usar código por e-mail</BusyLabel>
          </Button>
          <Button
            key="cancel"
            type="button"
            variant="outline"
            size="lg"
            className={cn(BUTTON_CLASS, "order-3 sm:order-1")}
            disabled={pending || sending}
            onClick={close}
          >
            Cancelar
          </Button>
        </DialogFooter>
      ) : (
        <DialogFooter>
          <Button
            key={`secondary-${step}`}
            type="button"
            variant="outline"
            size="lg"
            className={BUTTON_CLASS}
            disabled={pending || sending}
            onClick={step === "code" ? back : close}
          >
            {step === "intro"
              ? "Cancelar"
              : step === "code"
                ? "Voltar"
                : "Agora não"}
          </Button>
          {step === "intro" ? (
            passkeyMode ? null : (
              <Button
                key="send"
                ref={primaryRef}
                type="submit"
                size="lg"
                className={cn(BUTTON_CLASS, "relative")}
                disabled={!nameOk || sending || passkeys.isPending}
                aria-busy={sending || undefined}
              >
                {/* Until the passkeys are known, the label does not promise a code. */}
                <BusyLabel busy={sending}>
                  {passkeys.isPending ? confirmLabel : "Enviar código"}
                </BusyLabel>
              </Button>
            )
          ) : step === "code" ? (
            <Button
              key="confirm"
              type="submit"
              variant={confirmVariant}
              size="lg"
              className={cn(BUTTON_CLASS, "relative")}
              disabled={!ready}
              aria-busy={pending || undefined}
            >
              <BusyLabel busy={pending}>{confirmLabel}</BusyLabel>
            </Button>
          ) : followUp ? (
            <Button
              key="follow-up"
              ref={followRef}
              type="submit"
              size="lg"
              className={cn(BUTTON_CLASS, "relative")}
              disabled={pending}
              aria-busy={pending || undefined}
            >
              <BusyLabel busy={pending}>{followUp.label}</BusyLabel>
            </Button>
          ) : null}
        </DialogFooter>
      )}
    </form>
  )
}
