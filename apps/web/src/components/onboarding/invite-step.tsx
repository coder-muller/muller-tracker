import { zodResolver } from "@hookform/resolvers/zod"
import {
  IconAlertTriangle,
  IconCheck,
  IconMailForward,
  IconMinus,
} from "@tabler/icons-react"
import { Controller, useForm, useWatch } from "react-hook-form"
import { z } from "zod"

import { Button } from "@workspace/ui/components/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { AuthTextButton } from "@/components/auth/auth-link"
import { SubmitButton } from "@/components/auth/submit-button"
import { FormError } from "@/components/auth/text-field"
import { OnboardingPane } from "@/components/onboarding/onboarding-stage"
import { EmailChipsInput } from "@/components/workspaces/email-chips-input"
import { PresetPicker } from "@/components/workspaces/preset-picker"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { apiErrorMessage } from "@/lib/api"
import { useCurrentWorkspace } from "@/lib/workspaces/queries"
import { useInviteMembers } from "@/lib/workspaces/member-mutations"
import { inviteSchema, isValidEmail } from "@/lib/workspaces/schemas"
import type { InviteResult } from "@/lib/workspaces/types"
import type { AccessPresetKey } from "api/workspaces-shared"

function CreatedWorkspace() {
  const { data } = useCurrentWorkspace()

  if (!data) {
    return (
      <div className="flex items-center justify-center gap-2">
        <Skeleton className="size-6 rounded-md" />
        <Skeleton className="h-4 w-28" />
      </div>
    )
  }

  return (
    <div className="flex items-center justify-center gap-2 text-sm">
      <WorkspaceLogo
        name={data.workspace.name}
        logo={data.workspace.logo}
        mark={data.workspace.mark}
        size="sm"
      />
      <span className="max-w-48 truncate font-medium">
        {data.workspace.name}
      </span>
    </div>
  )
}

/**
 * "Convide sua equipe": several e-mails as chips and one access, or skip. The
 * workspace already exists at this point, so there is no way back to the first
 * step; the created workspace is shown instead.
 */
export function InviteStep({
  initialEmails,
  initialPreset = "basic",
  onSent,
  onSkip,
}: {
  initialEmails: string[]
  /** The access picked before going back or retrying. */
  initialPreset?: AccessPresetKey
  onSent: (results: InviteResult[], preset: AccessPresetKey) => void
  onSkip: () => void
}) {
  const invite = useInviteMembers()
  const form = useForm<
    z.input<typeof inviteSchema>,
    unknown,
    z.output<typeof inviteSchema>
  >({
    resolver: zodResolver(inviteSchema),
    defaultValues: { emails: initialEmails, preset: initialPreset },
  })
  const { errors, isSubmitting } = form.formState
  // Only valid addresses become invitations, so only they are counted.
  const count = useWatch({ control: form.control, name: "emails" }).filter(
    isValidEmail
  ).length

  async function onSubmit(values: z.output<typeof inviteSchema>) {
    try {
      const results = await invite.mutateAsync(values)
      onSent(results, values.preset)
    } catch (error) {
      form.setError("root", {
        message: apiErrorMessage(
          error,
          "Não foi possível enviar os convites. Tente novamente."
        ),
      })
    }
  }

  return (
    <OnboardingPane
      title="Convide sua equipe"
      description="Cada pessoa recebe um convite por e-mail. Você pode convidar mais gente depois."
    >
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        noValidate
        className="flex flex-col gap-6"
      >
        <CreatedWorkspace />

        <div className="flex flex-col gap-4">
          <Field
            data-invalid={errors.emails ? true : undefined}
            className="gap-1.5"
          >
            <FieldLabel
              htmlFor="invite-emails"
              className="text-xs text-muted-foreground"
            >
              E-mails
            </FieldLabel>
            <Controller
              control={form.control}
              name="emails"
              render={({ field }) => (
                <EmailChipsInput
                  id="invite-emails"
                  ref={field.ref}
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  disabled={isSubmitting}
                  invalid={Boolean(errors.emails)}
                  aria-describedby="invite-emails-hint invite-emails-error"
                />
              )}
            />
            <FieldDescription id="invite-emails-hint" className="text-xs">
              Digite um e-mail e toque em Adicionar, ou cole uma lista.
            </FieldDescription>
            <FieldError
              id="invite-emails-error"
              errors={[errors.emails]}
              className="animate-message-in text-xs"
            />
          </Field>

          <Field
            data-invalid={errors.preset ? true : undefined}
            className="gap-1.5"
          >
            <FieldLabel
              id="invite-preset-label"
              className="text-xs text-muted-foreground"
            >
              Acesso
            </FieldLabel>
            <Controller
              control={form.control}
              name="preset"
              render={({ field }) => (
                <PresetPicker
                  aria-labelledby="invite-preset-label"
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(errors.preset)}
                />
              )}
            />
            <FieldError
              errors={[errors.preset]}
              className="animate-message-in text-xs"
            />
          </Field>
        </div>

        <div className="flex flex-col gap-3">
          <FormError error={errors.root} />
          <SubmitButton pending={isSubmitting}>
            {count > 1 ? `Enviar ${count} convites` : "Enviar convites"}
          </SubmitButton>
          <p className="flex items-center justify-center gap-6 pt-1">
            <AuthTextButton disabled={isSubmitting} onClick={onSkip}>
              Pular por enquanto
            </AuthTextButton>
          </p>
        </div>
      </form>
    </OnboardingPane>
  )
}

const STATUS: Record<
  InviteResult["status"],
  { label: string; ok: boolean; icon: typeof IconCheck }
> = {
  invited: { label: "Convite enviado", ok: true, icon: IconCheck },
  already_member: {
    label: "Já faz parte do workspace",
    ok: true,
    icon: IconMinus,
  },
  already_invited: {
    label: "Já tem um convite pendente",
    ok: true,
    icon: IconMinus,
  },
  invalid: { label: "E-mail inválido", ok: false, icon: IconAlertTriangle },
  failed: {
    label: "Não foi possível enviar agora — reenvie depois em Membros",
    ok: false,
    icon: IconAlertTriangle,
  },
}

/**
 * What happened to each address, all at once, in a calm sentence and a list.
 * Problems stay readable (text and icon, not just colour) and can be fixed:
 * "Corrigir e reenviar" goes back with only the invalid e-mails.
 */
export function InviteResults({
  results,
  onFix,
  onFinish,
}: {
  results: InviteResult[]
  onFix: (emails: string[]) => void
  onFinish: () => void
}) {
  const sent = results.filter((result) => result.status === "invited").length
  const problems = results.filter((result) => !STATUS[result.status].ok)
  // Only invalid addresses go back to be corrected. A `failed` row is a valid,
  // new address whose e-mail did not go out; sending it again as a new invite
  // would answer `already_invited`, so it is resent later from Membros.
  const fixable = results.filter((result) => result.status === "invalid")

  const title =
    sent > 0
      ? sent === 1
        ? "Convite enviado"
        : "Convites enviados"
      : "Nenhum convite novo"
  const description =
    problems.length > 0
      ? "Alguns e-mails precisam de atenção."
      : sent > 0
        ? "Quando aceitarem, aparecem no seu workspace."
        : "Todas essas pessoas já estavam no workspace."

  return (
    <OnboardingPane title={title} description={description}>
      <div className="flex flex-col gap-6">
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {results.map((result) => {
            const status = STATUS[result.status]
            const Icon = status.icon

            return (
              <li
                key={result.email}
                className="flex items-center gap-3 px-3 py-2.5"
              >
                <span
                  aria-hidden
                  className={
                    status.ok
                      ? "flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-foreground"
                      : "flex size-6 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive"
                  }
                >
                  <Icon className="size-3.5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{result.email}</span>
                  <span
                    className={
                      status.ok
                        ? "text-xs text-muted-foreground"
                        : "text-xs text-destructive"
                    }
                  >
                    {status.label}
                  </span>
                </div>
              </li>
            )
          })}
        </ul>

        <div className="flex flex-col gap-3">
          <Button
            size="lg"
            className="h-11 w-full rounded-lg"
            onClick={onFinish}
          >
            Ir para o workspace
          </Button>
          {fixable.length > 0 ? (
            <p className="pt-1 text-center">
              <AuthTextButton
                onClick={() => onFix(fixable.map((result) => result.email))}
              >
                <IconMailForward
                  aria-hidden
                  className="mr-1 inline size-3.5 align-text-bottom"
                />
                Corrigir e reenviar
              </AuthTextButton>
            </p>
          ) : null}
        </div>
      </div>
    </OnboardingPane>
  )
}
