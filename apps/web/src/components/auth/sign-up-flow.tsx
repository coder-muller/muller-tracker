import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { getRouteApi } from "@tanstack/react-router"
import { useForm } from "react-hook-form"
import type { z } from "zod"

import { FieldGroup } from "@workspace/ui/components/field"

import { AuthLink, AuthTextButton } from "@/components/auth/auth-link"
import { AuthStage } from "@/components/auth/auth-stage"
import { PasswordChecklist } from "@/components/auth/password-checklist"
import type { StepDirection } from "@/components/auth/step-transition"
import { SubmitButton } from "@/components/auth/submit-button"
import { FormError, TextField } from "@/components/auth/text-field"
import { useFocusFirstField } from "@/components/auth/use-focus-first-field"
import {
  VerifyCodeStep,
  verifyHeading,
} from "@/components/auth/verify-code-step"
import { authClient } from "@/lib/auth/client"
import { signUpSchema } from "@/lib/auth/credential-schemas"
import { authErrorMessage, NETWORK_ERROR } from "@/lib/auth/error-messages"

type Step = "form" | "verify"

const authRoute = getRouteApi("/_auth")

/**
 * Sign-up, then the code, in this one flow. Verifying the code signs the new
 * account in, so nothing secret has to be carried between the two steps.
 */
export function SignUpFlow() {
  const { email: initialEmail } = authRoute.useSearch()
  const [step, setStep] = useState<Step>("form")
  const [direction, setDirection] = useState<StepDirection>(1)
  const [account, setAccount] = useState({
    name: "",
    email: initialEmail ?? "",
  })

  function go(target: Step, dir: StepDirection) {
    setDirection(dir)
    setStep(target)
  }

  const heading =
    step === "form"
      ? { title: "Crie sua conta", description: "Leva menos de um minuto." }
      : verifyHeading(account.email)

  return (
    <AuthStage
      stepKey={step}
      direction={direction}
      mark={step === "verify" ? "mail" : "logo"}
      title={heading.title}
      description={heading.description}
    >
      {step === "form" ? (
        <SignUpFields
          initialValues={account}
          onSignedUp={(values) => {
            setAccount(values)
            go("verify", 1)
          }}
        />
      ) : (
        <VerifyCodeStep
          email={account.email}
          footer={
            <AuthTextButton onClick={() => go("form", -1)}>
              Usar outro e-mail
            </AuthTextButton>
          }
        />
      )}
    </AuthStage>
  )
}

function SignUpFields({
  initialValues,
  onSignedUp,
}: {
  initialValues: { name: string; email: string }
  onSignedUp: (values: { name: string; email: string }) => void
}) {
  const next = authRoute.useSearch({ select: (search) => search.next })
  const form = useForm<
    z.input<typeof signUpSchema>,
    unknown,
    z.output<typeof signUpSchema>
  >({
    resolver: zodResolver(signUpSchema),
    defaultValues: { ...initialValues, password: "" },
  })
  const { errors, isSubmitting } = form.formState

  useFocusFirstField(() => form.setFocus("name"), { touchSafe: true })

  async function onSubmit(values: z.output<typeof signUpSchema>) {
    try {
      const { error } = await authClient.signUp.email(values)

      if (!error) {
        // An email already in use answers with a fake success, so this is
        // the same screen either way.
        onSignedUp({ name: values.name, email: values.email })
        return
      }

      form.setError("root", {
        message: authErrorMessage(
          error,
          "Não foi possível criar a conta. Tente novamente."
        ),
      })
    } catch {
      form.setError("root", { message: NETWORK_ERROR })
    }

    form.setFocus("email")
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        noValidate
        className="flex flex-col gap-4"
      >
        <FieldGroup className="gap-3">
          <TextField
            id="sign-up-name"
            label="Nome"
            placeholder="Nome e sobrenome"
            autoComplete="name"
            error={errors.name}
            {...form.register("name")}
          />
          <TextField
            id="sign-up-email"
            label="E-mail"
            type="email"
            placeholder="nome@exemplo.com"
            autoComplete="email"
            inputMode="email"
            error={errors.email}
            {...form.register("email")}
          />
          <div className="flex flex-col gap-2">
            <TextField
              id="sign-up-password"
              hintIds="sign-up-password-rules"
              label="Senha"
              password
              autoComplete="new-password"
              error={errors.password}
              {...form.register("password")}
            />
            <PasswordChecklist
              id="sign-up-password-rules"
              control={form.control}
              name="password"
            />
          </div>
          <FormError error={errors.root} />
        </FieldGroup>

        <SubmitButton pending={isSubmitting}>Criar conta</SubmitButton>
      </form>

      <p className="pt-2 text-center text-sm text-muted-foreground">
        Já tem conta?{" "}
        <AuthLink
          to="/sign-in"
          search={{ next }}
          className="font-medium text-foreground"
        >
          Entrar
        </AuthLink>
      </p>
    </div>
  )
}
