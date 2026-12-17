import { FieldError } from "@workspace/ui/components/field"
import { Spinner } from "@workspace/ui/components/spinner"

import { IconCheck } from "@tabler/icons-react"
import type { FieldErrorLike } from "@/components/auth/text-field"

/**
 * One reserved line under the code, so nothing around it moves: the reason a
 * code was rejected, "checking", "accepted" (a calm tick before the page
 * moves on) or a note such as "new code sent".
 */
export function OtpStatus({
  id,
  pending,
  accepted,
  notice,
  error,
}: {
  id: string
  pending?: boolean
  accepted?: boolean
  notice?: string | null
  error?: FieldErrorLike
}) {
  return (
    <div id={id} className="flex min-h-5 items-center justify-center text-sm">
      {error?.message ? (
        <FieldError
          errors={[error]}
          className="animate-message-in text-center text-sm"
        />
      ) : accepted ? (
        <output className="flex animate-message-in items-center gap-1.5 text-foreground">
          <IconCheck aria-hidden className="size-4" />
          Código confirmado
        </output>
      ) : pending ? (
        <output className="flex animate-message-in items-center gap-2 text-muted-foreground">
          <Spinner role="presentation" aria-hidden className="size-3.5" />
          Verificando…
        </output>
      ) : notice ? (
        <output className="animate-message-in text-center text-muted-foreground">
          {notice}
        </output>
      ) : null}
    </div>
  )
}
