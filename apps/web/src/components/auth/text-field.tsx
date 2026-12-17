import type { ComponentProps, ReactNode } from "react"

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { cn } from "@workspace/ui/lib/utils"

import { PasswordInput } from "@/components/auth/password-input"

/** What react-hook-form hands over: `errors.email`, `errors.root`. */
export type FieldErrorLike = { message?: string } | undefined

type TextFieldProps = Omit<ComponentProps<typeof Input>, "id"> & {
  id: string
  label: ReactNode
  /** Single-field steps keep the label for screen readers only. */
  hideLabel?: boolean
  /** Sits on the right of the label, e.g. "Esqueci a senha". */
  labelAction?: ReactNode
  description?: ReactNode
  /** Ids of hints rendered outside the field, e.g. the password checklist. */
  hintIds?: string
  error?: FieldErrorLike
  password?: boolean
}

/**
 * Field + label + control + helper/error, wired with `aria-invalid` and
 * `aria-describedby`. `register()` spreads straight onto it (the ref reaches
 * the input), so typing never re-renders the form.
 */
export function TextField({
  id,
  label,
  hideLabel,
  labelAction,
  description,
  hintIds,
  error,
  password,
  type = "text",
  className,
  ...props
}: TextFieldProps) {
  const descriptionId = `${id}-description`
  const errorId = `${id}-error`
  const describedBy =
    [
      error?.message ? errorId : null,
      description ? descriptionId : null,
      hintIds ?? null,
    ]
      .filter(Boolean)
      .join(" ") || undefined

  const control = {
    id,
    "aria-invalid": error?.message ? true : undefined,
    "aria-describedby": describedBy,
  } as const

  return (
    <Field data-invalid={error?.message ? true : undefined} className="gap-1.5">
      <div
        className={cn(
          "flex items-center justify-between gap-3",
          hideLabel && !labelAction && "sr-only"
        )}
      >
        <FieldLabel
          htmlFor={id}
          className={cn(
            "text-xs text-muted-foreground group-data-[invalid=true]/field:text-destructive",
            hideLabel && "sr-only"
          )}
        >
          {label}
        </FieldLabel>
        {labelAction}
      </div>
      {password ? (
        <PasswordInput {...control} className={className} {...props} />
      ) : (
        <Input
          {...control}
          type={type}
          className={cn("h-11 rounded-lg px-3.5", className)}
          {...props}
        />
      )}
      {description ? (
        <FieldDescription id={descriptionId} className="text-xs">
          {description}
        </FieldDescription>
      ) : null}
      <FieldError
        id={errorId}
        errors={[error]}
        className="animate-message-in text-xs"
      />
    </Field>
  )
}

/** An error about the whole form (network, rate limit), under its fields. */
export function FormError({ error }: { error?: FieldErrorLike }) {
  return <FieldError errors={[error]} className="animate-message-in text-xs" />
}
