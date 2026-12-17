import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { OutlineButton, SubmitButton } from "@/components/auth/submit-button"
import { FormError, TextField } from "@/components/auth/text-field"
import { MarkWalker } from "@/components/workspaces/mark-walker"
import { useLocalLook } from "@/components/workspaces/use-local-look"
import { useLogoEditor } from "@/components/workspaces/use-logo-editor"
import { apiErrorMessage } from "@/lib/api"
import { queryKeys } from "@/lib/query-keys"
import { removeProjectLogo, uploadProjectLogo } from "@/lib/tasks/api"
import { useCreateProject, useUpdateProject } from "@/lib/tasks/mutations"
import { useProjects } from "@/lib/tasks/queries"
import {
  isProjectKey,
  normalizeProjectKey,
  PROJECT_NAME_MAX,
  suggestProjectKey,
  type Project,
} from "@/lib/tasks/shared"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

const schema = z.object({
  name: z
    .string("Informe o nome do projeto")
    .trim()
    .min(2, "O nome deve ter pelo menos 2 caracteres")
    .max(
      PROJECT_NAME_MAX,
      `O nome deve ter no máximo ${PROJECT_NAME_MAX} caracteres`
    )
    .transform((value) => value.replace(/\s+/g, " ")),
  key: z.string().refine(isProjectKey, "A sigla tem de 2 a 5 letras, de A a Z"),
})

/** The picture is sent after the project exists; a failure keeps the drawn mark. */
const LOGO_NOT_SENT =
  "O projeto foi salvo, mas a imagem não foi enviada. Tente de novo ao editar."

/**
 * "Novo projeto" and "Editar projeto": a name, the key (suggested from the
 * name and editable only here, at creation: tasks are named by it), and the
 * mark, walked exactly like a workspace's.
 */
export function ProjectDialog({
  open,
  onOpenChange,
  project,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Editing this one; absent: creating. */
  project?: Project | undefined
}) {
  const editing = project !== undefined
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const navigate = useNavigate()
  const projects = useProjects().data
  const create = useCreateProject()
  const update = useUpdateProject()
  const local = useLocalLook(
    project
      ? {
          initial: { mark: project.mark, useLogo: project.logo !== null },
          stored: project.logo,
        }
      : undefined
  )
  const form = useForm<
    z.input<typeof schema>,
    unknown,
    z.output<typeof schema>
  >({
    resolver: zodResolver(schema),
    defaultValues: { name: project?.name ?? "", key: project?.key ?? "" },
  })
  const { errors, isSubmitting } = form.formState
  // Until the key is typed by hand it follows the name.
  const [keyTouched, setKeyTouched] = useState(editing)
  const name = useWatch({ control: form.control, name: "name" })
  const logoEditor = useLogoEditor({
    value: local.value,
    ops: local.ops,
    quiet: true,
    disabled: isSubmitting,
  })

  const taken = projects?.map((item) => item.key) ?? []
  const nameField = form.register("name", {
    onChange: (event: { target: { value: string } }) => {
      if (keyTouched) return
      form.setValue("key", suggestProjectKey(event.target.value, taken), {
        shouldValidate: form.formState.isSubmitted,
      })
    },
  })
  const keyField = form.register("key", {
    onChange: (event: { target: { value: string } }) => {
      setKeyTouched(true)
      form.setValue("key", normalizeProjectKey(event.target.value))
    },
  })

  async function sendLogo(id: string) {
    if (local.blob) {
      try {
        await uploadProjectLogo(id, local.blob, {
          onProgress: () => undefined,
          signal: new AbortController().signal,
        })
      } catch {
        toast.warning(LOGO_NOT_SENT)
      }
    } else if (project?.logo && !local.look.useLogo) {
      try {
        await removeProjectLogo(id)
      } catch {
        toast.warning("Não foi possível tirar a imagem do projeto.")
      }
    }
    await queryClient.invalidateQueries({
      queryKey: queryKeys.projects(workspaceId),
    })
  }

  async function onSubmit(values: z.output<typeof schema>) {
    try {
      if (project) {
        await update.mutateAsync({
          id: project.id,
          name: values.name,
          mark: local.look.mark,
        })
        await sendLogo(project.id)
        onOpenChange(false)
        toast.success("Projeto atualizado")
        return
      }
      const created = await create.mutateAsync({
        name: values.name,
        key: values.key,
        mark: local.look.mark,
      })
      await sendLogo(created.id)
      onOpenChange(false)
      toast.success("Projeto criado")
      await navigate({ to: "/projects/$key", params: { key: created.key } })
    } catch (error) {
      form.setError("root", {
        message: apiErrorMessage(
          error,
          "Não foi possível salvar o projeto. Tente novamente."
        ),
      })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-6 sm:max-w-md"
        initialFocus={(type) =>
          type === "touch" ? null : document.getElementById("project-name")
        }
      >
        <DialogHeader>
          <DialogTitle className="text-base">
            {editing ? "Editar projeto" : "Novo projeto"}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "A sigla não muda: as tarefas são chamadas por ela."
              : "Um projeto reúne as tarefas de um app ou de uma frente de trabalho."}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-6"
        >
          <MarkWalker
            size="md"
            name={name}
            look={local.look}
            onLookChange={local.setLook}
            logoEditor={logoEditor}
            disabled={isSubmitting}
          />
          <div className="grid grid-cols-[1fr_6.5rem] gap-3">
            <TextField
              id="project-name"
              label="Nome"
              placeholder="Müller Calendar"
              autoComplete="off"
              maxLength={PROJECT_NAME_MAX}
              disabled={isSubmitting}
              error={errors.name}
              {...nameField}
            />
            <TextField
              id="project-key"
              label="Sigla"
              placeholder="CAL"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={5}
              disabled={isSubmitting || editing}
              error={errors.key}
              className="font-mono uppercase"
              {...keyField}
            />
          </div>
          <div className="flex flex-col gap-3">
            <FormError error={errors.root} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <OutlineButton
                className="sm:w-auto"
                disabled={isSubmitting}
                onClick={() => onOpenChange(false)}
              >
                Cancelar
              </OutlineButton>
              <SubmitButton className="sm:w-auto" pending={isSubmitting}>
                {editing ? "Salvar" : "Criar projeto"}
              </SubmitButton>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
