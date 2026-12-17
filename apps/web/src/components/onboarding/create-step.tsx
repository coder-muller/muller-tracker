import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"

import { AuthTextButton } from "@/components/auth/auth-link"
import { SubmitButton } from "@/components/auth/submit-button"
import { FormError, TextField } from "@/components/auth/text-field"
import { useFocusFirstField } from "@/components/auth/use-focus-first-field"
import { OnboardingPane } from "@/components/onboarding/onboarding-stage"
import { useCreateFirstWorkspace } from "@/components/onboarding/use-onboarding-actions"
import { LookFields } from "@/components/workspaces/look-fields"
import { useLocalLook } from "@/components/workspaces/use-local-look"
import { useLogoEditor } from "@/components/workspaces/use-logo-editor"
import { apiErrorMessage } from "@/lib/api"
import { LOGO_NOT_SENT } from "@/lib/workspaces/logo"
import {
  WORKSPACE_NAME_MAX,
  workspaceNameSchema,
} from "@/lib/workspaces/schemas"
import { toast } from "@/lib/toast"

const schema = z.object({ name: workspaceNameSchema })

/**
 * "Crie seu workspace": the name and how it looks. The mark starts random, so
 * typing a name and continuing already gives a good one; the person can draw
 * another from a shape and a palette, or send a picture (cropped here, sent as
 * soon as the workspace exists).
 */
export function CreateStep({ onBack }: { onBack?: (() => void) | undefined }) {
  const { create, wasCreated } = useCreateFirstWorkspace()
  const local = useLocalLook()
  const form = useForm<
    z.input<typeof schema>,
    unknown,
    z.output<typeof schema>
  >({
    resolver: zodResolver(schema),
    defaultValues: { name: "" },
  })
  const { errors, isSubmitting } = form.formState
  const name = useWatch({ control: form.control, name: "name" })
  const logoEditor = useLogoEditor({
    value: local.value,
    ops: local.ops,
    quiet: true,
    disabled: isSubmitting,
  })

  useFocusFirstField(() => form.setFocus("name"), { touchSafe: true })

  async function onSubmit(values: z.output<typeof schema>) {
    try {
      const result = await create.mutateAsync({
        name: values.name,
        mark: local.look.mark,
        logoBlob: local.blob,
      })
      if (!result.logoSent) toast.warning(LOGO_NOT_SENT)
    } catch (error) {
      form.setError("root", {
        message: apiErrorMessage(
          error,
          wasCreated()
            ? "O workspace foi criado, mas não foi possível abri-lo. Tente novamente."
            : "Não foi possível criar o workspace. Tente novamente."
        ),
      })
    }
  }

  return (
    <OnboardingPane
      title="Crie seu workspace"
      description="É onde sua equipe se organiza. Você pode mudar tudo depois."
    >
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        noValidate
        className="flex flex-col gap-6"
      >
        <LookFields
          name={name}
          look={local.look}
          onLookChange={local.setLook}
          logoEditor={logoEditor}
          disabled={isSubmitting}
          nameField={
            <TextField
              id="workspace-name"
              label="Nome do workspace"
              placeholder="Família Silva"
              autoComplete="off"
              maxLength={WORKSPACE_NAME_MAX}
              disabled={isSubmitting}
              error={errors.name}
              {...form.register("name")}
            />
          }
        />

        <div className="flex flex-col gap-3">
          <FormError error={errors.root} />
          <SubmitButton pending={isSubmitting}>Criar workspace</SubmitButton>
          {onBack ? (
            <p className="pt-1 text-center">
              <AuthTextButton disabled={isSubmitting} onClick={onBack}>
                Voltar aos convites
              </AuthTextButton>
            </p>
          ) : null}
        </div>
      </form>
    </OnboardingPane>
  )
}
