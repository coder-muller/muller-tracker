import {
  PASSWORD_DIGIT,
  PASSWORD_MIN_LENGTH,
  PASSWORD_UPPERCASE,
} from "api/auth-constants"
import {
  useWatch,
  type Control,
  type FieldPath,
  type FieldValues,
} from "react-hook-form"

import { cn } from "@workspace/ui/lib/utils"

import { IconCheck } from "@tabler/icons-react"

/**
 * Live rules for a new password. It lists exactly what the schema enforces
 * (length, an uppercase letter, a digit), nothing invented on top. It watches the field itself,
 * so typing re-renders this list and not the form around it. The tick fades
 * in and the colours follow in 150ms.
 */
export function PasswordChecklist<T extends FieldValues>({
  id,
  control,
  name,
}: {
  /** Referenced by the password input's `aria-describedby`. */
  id: string
  control: Control<T>
  name: FieldPath<T>
}) {
  const value: unknown = useWatch({ control, name })
  const password = typeof value === "string" ? value : ""
  const rules = [
    {
      label: `Pelo menos ${PASSWORD_MIN_LENGTH} caracteres`,
      met: password.length >= PASSWORD_MIN_LENGTH,
    },
    { label: "Uma letra maiúscula", met: PASSWORD_UPPERCASE.test(password) },
    { label: "Um número", met: PASSWORD_DIGIT.test(password) },
  ]

  return (
    <ul
      id={id}
      aria-label="Requisitos da senha"
      className="flex flex-col gap-1"
    >
      {rules.map(({ label, met }) => (
        <li
          key={label}
          className={cn(
            "flex items-center gap-1.5 text-xs transition-colors duration-150",
            met ? "text-foreground" : "text-muted-foreground"
          )}
        >
          <span
            aria-hidden
            className={cn(
              "flex size-3.5 items-center justify-center rounded-full border transition-colors duration-150",
              met
                ? "border-transparent bg-foreground text-background"
                : "border-border"
            )}
          >
            <IconCheck
              strokeWidth={3}
              className={cn(
                "size-2.5 transition-opacity duration-150",
                met ? "opacity-100" : "opacity-0"
              )}
            />
          </span>
          {label}
          <span className="sr-only">{met ? ", atendido" : ", pendente"}</span>
        </li>
      ))}
    </ul>
  )
}
