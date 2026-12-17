import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"

import { OutlineButton, SubmitButton } from "@/components/auth/submit-button"
import { FormError, TextField } from "@/components/auth/text-field"
import { LookFields } from "@/components/workspaces/look-fields"
import { useLocalLook } from "@/components/workspaces/use-local-look"
import { useLogoEditor } from "@/components/workspaces/use-logo-editor"
import { apiErrorMessage } from "@/lib/api"
import { LOGO_NOT_SENT } from "@/lib/workspaces/logo"
import {
  workspaceNameSchema,
  WORKSPACE_NAME_MAX,
} from "@/lib/workspaces/schemas"
import { useCreateWorkspace } from "@/lib/workspaces/workspace-mutations"
import { toast } from "@/lib/toast"

const schema = z.object({ name: workspaceNameSchema })

/**
 * Name and look of a new workspace. The mark starts random (the default for
 * every workspace); the person can draw another or send a picture, which is
 * cropped here and sent right after the workspace is created.
 * On success the workspace is already active: `onCreated` decides where to go.
 */
export function CreateWorkspaceForm({
  onCreated,
  onCancel,
}: {
  onCreated: () => void | Promise<void>
  /** Shows a Cancel button beside the submit. */
  onCancel?: () => void
}) {
  const create = useCreateWorkspace()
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

  async function onSubmit(values: z.output<typeof schema>) {
    let logoSent: boolean
    try {
      const result = await create.mutateAsync({
        name: values.name,
        mark: local.look.mark,
        logoBlob: local.blob,
      })
      logoSent = result.logoSent
    } catch (error) {
      form.setError("root", {
        message: apiErrorMessage(
          error,
          "Não foi possível criar o workspace. Tente novamente."
        ),
      })
      return
    }

    await onCreated()
    if (!logoSent) toast.warning(LOGO_NOT_SENT)
  }

  return (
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
            label="Nome"
            placeholder="Família Silva"
            autoComplete="off"
            maxLength={WORKSPACE_NAME_MAX}
            disabled={isSubmitting}
            error={errors.name}
            description="Dá para mudar o nome e o logo depois."
            {...form.register("name")}
          />
        }
      />

      <div className="flex flex-col gap-3">
        <FormError error={errors.root} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {onCancel ? (
            <OutlineButton
              className="sm:w-auto"
              disabled={isSubmitting}
              onClick={onCancel}
            >
              Cancelar
            </OutlineButton>
          ) : null}
          <SubmitButton className="sm:w-auto" pending={isSubmitting}>
            Criar workspace
          </SubmitButton>
        </div>
      </div>
    </form>
  )
}
