import type { ComponentProps } from "react"
import { useState } from "react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@workspace/ui/components/input-group"
import { cn } from "@workspace/ui/lib/utils"

import { IconEye, IconEyeOff } from "@tabler/icons-react"

const SWAP =
  "absolute inset-0 transition-opacity duration-[120ms] ease-out-strong"

/**
 * Password field with a show/hide toggle. The eye and the slashed eye
 * crossfade in place (120ms, no rotation). `ref` and the rest go to the
 * input, so `register()` works as on any other field.
 */
export function PasswordInput({
  className,
  disabled,
  placeholder = "••••••••",
  ...props
}: Omit<ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false)

  return (
    <InputGroup
      className={cn("h-11 rounded-lg", className)}
      data-disabled={disabled || undefined}
    >
      <InputGroupInput
        {...props}
        className="h-full px-3.5"
        placeholder={placeholder}
        disabled={disabled}
        type={visible ? "text" : "password"}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-sm"
          disabled={disabled}
          aria-label="Mostrar senha"
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
          className="relative rounded-md after:absolute after:-inset-1.5"
        >
          <span aria-hidden className="relative size-4">
            <IconEye className={cn(SWAP, visible && "opacity-0")} />
            <IconEyeOff className={cn(SWAP, !visible && "opacity-0")} />
          </span>
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
