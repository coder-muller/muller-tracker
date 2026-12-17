import { zodResolver } from "@hookform/resolvers/zod"
import { getRouteApi, useNavigate } from "@tanstack/react-router"
import { useForm } from "react-hook-form"
import type { z } from "zod"

import { FieldGroup } from "@workspace/ui/components/field"

import { AuthLink } from "@/components/auth/auth-link"
import { AuthStage } from "@/components/auth/auth-stage"
import { SubmitButton } from "@/components/auth/submit-button"
import { TextField } from "@/components/auth/text-field"
import { useFocusFirstField } from "@/components/auth/use-focus-first-field"
import { authClient } from "@/lib/auth/client"
import { emailStepSchema } from "@/lib/auth/credential-schemas"
import { authErrorMessage, NETWORK_ERROR } from "@/lib/auth/error-messages"

const authRoute = getRouteApi("/_auth")

export function ForgotPasswordFlow() {
  const { email: initialEmail, next } = authRoute.useSearch()
  const navigate = useNavigate()
  const form = useForm<
    z.input<typeof emailStepSchema>,
    unknown,
    z.output<typeof emailStepSchema>
  >({
    resolver: zodResolver(emailStepSchema),
    defaultValues: { email: initialEmail ?? "" },
  })
  const { errors, isSubmitting } = form.formState

  useFocusFirstField(() => form.setFocus("email"), { touchSafe: true })

  async function onSubmit({ email }: z.output<typeof emailStepSchema>) {
    try {
      const { error } = await authClient.emailOtp.sendVerificationOtp({
        email,
        type: "forget-password",
      })

      if (!error) {
        await navigate({ to: "/reset-password", search: { email, next } })
        return
      }

      form.setError("root", {
        message: authErrorMessage(
          error,
          "Não foi possível enviar o código. Tente novamente."
        ),
      })
    } catch {
      form.setError("root", { message: NETWORK_ERROR })
    }

    form.setFocus("email")
  }

  return (
    <AuthStage
      stepKey="forgot-password"
      title="Esqueceu a senha?"
      description="Informe seu e-mail e enviaremos um código para criar uma nova."
    >
      <div className="flex flex-col gap-4">
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-3"
        >
          <FieldGroup className="gap-2">
            <TextField
              id="forgot-email"
              label="E-mail"
              hideLabel
              type="email"
              placeholder="nome@exemplo.com"
              autoComplete="email"
              inputMode="email"
              error={errors.email ?? errors.root}
              {...form.register("email")}
            />
          </FieldGroup>

          <SubmitButton pending={isSubmitting}>Enviar código</SubmitButton>
        </form>

        <p className="pt-2 text-center">
          <AuthLink to="/sign-in" search={{ next }}>
            Voltar para entrar
          </AuthLink>
        </p>
      </div>
    </AuthStage>
  )
}
