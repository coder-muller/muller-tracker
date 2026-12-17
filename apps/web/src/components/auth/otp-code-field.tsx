import type { Ref } from "react"
import { OTP_LENGTH } from "api/auth-constants"

import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@workspace/ui/components/input-otp"
import { cn } from "@workspace/ui/lib/utils"

/** Digits only, the same pattern `input-otp` exports as REGEXP_ONLY_DIGITS. */
const DIGITS_ONLY = "^\\d+$"

const HALF = OTP_LENGTH / 2
const FIRST_GROUP = Array.from({ length: HALF }, (_, i) => i)
const SECOND_GROUP = Array.from(
  { length: OTP_LENGTH - HALF },
  (_, i) => i + HALF
)

/** Slots share the column, so six of them fit a 320px phone. */
const SLOT_CLASS =
  "h-12 min-w-0 flex-1 font-mono text-xl tabular-nums first:rounded-l-lg last:rounded-r-lg"

/**
 * The six slots. Controlled (it sits in a react-hook-form `Controller`);
 * pasting, `one-time-code` autofill and the numeric keyboard come from
 * `input-otp`. The shake is a CSS animation that plays whenever `invalid`
 * turns on, and reduced motion keeps only the red state.
 */
export function OtpCodeField({
  id,
  value,
  onChange,
  onComplete,
  onBlur,
  disabled,
  invalid,
  inputRef,
  "aria-describedby": describedBy,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  onComplete?: () => void
  onBlur?: () => void
  disabled?: boolean
  invalid?: boolean
  inputRef?: Ref<HTMLInputElement>
  "aria-describedby"?: string
}) {
  return (
    <div
      className={cn(
        "flex justify-center",
        invalid && "animate-shake motion-reduce:animate-none"
      )}
    >
      <InputOTP
        id={id}
        ref={inputRef}
        maxLength={OTP_LENGTH}
        pattern={DIGITS_ONLY}
        inputMode="numeric"
        autoComplete="one-time-code"
        disabled={disabled}
        value={value}
        onChange={onChange}
        onComplete={onComplete}
        onBlur={onBlur}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        containerClassName="w-full"
      >
        <InputOTPGroup className="flex-1">
          {FIRST_GROUP.map((index) => (
            <InputOTPSlot key={index} index={index} className={SLOT_CLASS} />
          ))}
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup className="flex-1">
          {SECOND_GROUP.map((index) => (
            <InputOTPSlot key={index} index={index} className={SLOT_CLASS} />
          ))}
        </InputOTPGroup>
      </InputOTP>
    </div>
  )
}
