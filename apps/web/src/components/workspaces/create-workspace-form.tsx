import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"

import { OutlineButton, SubmitButton } from "@/components/auth/submit-button"
import { FormError, TextField } from "@/components/auth/text-field"
import { ImageField } from "@/components/images/image-field"
import { useLocalLogo } from "@/components/images/use-local-logo"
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
 * Name and logo of a new workspace. The logo starts as a random DiceBear
 * squircle (the default for every workspace); the person can draw another or
 * pick and crop a picture, which is sent right after the workspace is created.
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
  const logo = useLocalLogo()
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

  async function onSubmit(values: z.output<typeof schema>) {
    let logoSent: boolean
    try {
      const result = await create.mutateAsync({
        name: values.name,
        logo: logo.drawn,
        logoBlob: logo.blob,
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
      <div className="flex flex-col gap-4">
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
        <ImageField
          disabled={isSubmitting}
          quiet
          kind="workspace"
          name={name || "Workspace"}
          value={logo.value}
          ops={logo.ops}
          description="Sorteamos um para você. Envie o seu, se preferir."
          className="rounded-xl border p-3.5"
        />
      </div>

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
