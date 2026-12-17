import { useEffect, useRef, useState } from "react"
import { OTP_RESEND_COOLDOWN_SECONDS } from "api/auth-constants"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import type { ResendOutcome } from "@/components/auth/run-resend"

function formatRemaining(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`
}

/**
 * A small outline pill: "Reenviar em 0:42" while cooling down, "Reenviar"
 * after. The countdown is set in Geist Mono with a fixed width, so a digit
 * changing never moves the label, and the pill keeps one width in every state.
 */
export function ResendCodeButton({
  onResend,
  startCoolingDown = true,
  initialSeconds = OTP_RESEND_COOLDOWN_SECONDS,
  disabled = false,
}: {
  onResend: () => Promise<ResendOutcome>
  startCoolingDown?: boolean
  /** The wait the server reported, when it differs from the default. */
  initialSeconds?: number
  disabled?: boolean
}) {
  // How long the running cycle lasts: the server's word, else the default.
  const duration = useRef(initialSeconds)
  const [remaining, setRemaining] = useState(
    startCoolingDown ? initialSeconds : 0
  )
  // Bumped on every (re)start so the ticking effect re-arms.
  const [cycle, setCycle] = useState(startCoolingDown ? 1 : 0)
  const [sending, setSending] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (cycle === 0) return undefined

    // Wall-clock based, so a background tab does not drift.
    const endsAt = Date.now() + duration.current * 1000
    const interval = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
      setRemaining(left)
      if (left === 0) {
        window.clearInterval(interval)
        setReady(true)
      }
    }, 250)

    return () => window.clearInterval(interval)
  }, [cycle])

  async function handleClick() {
    if (disabled || sending || remaining > 0) return

    setSending(true)
    try {
      const outcome = await onResend()
      if (outcome.sent || outcome.rateLimited) {
        const seconds =
          (outcome.sent ? outcome.cooldownSeconds : outcome.retryAfter) ??
          OTP_RESEND_COOLDOWN_SECONDS
        duration.current = seconds
        setReady(false)
        setRemaining(seconds)
        setCycle((current) => current + 1)
      }
    } finally {
      setSending(false)
    }
  }

  const cooling = remaining > 0

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || cooling || sending}
        onClick={handleClick}
        className={cn(
          "h-8 min-w-40 rounded-full px-3.5 text-muted-foreground after:absolute after:inset-x-0 after:-inset-y-1.5 hover:text-foreground disabled:opacity-100",
          "relative",
          cooling && "disabled:text-muted-foreground/70"
        )}
      >
        {sending ? (
          <>
            <Spinner role="presentation" aria-hidden />
            Reenviando…
          </>
        ) : cooling ? (
          <>
            Reenviar em{" "}
            <span className="inline-block min-w-[4ch] text-left font-mono tabular-nums">
              {formatRemaining(remaining)}
            </span>
          </>
        ) : (
          "Reenviar código"
        )}
      </Button>
      <span aria-live="polite" className="sr-only">
        {ready && !cooling ? "Você já pode reenviar o código." : ""}
      </span>
    </>
  )
}
