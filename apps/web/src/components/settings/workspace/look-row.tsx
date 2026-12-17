import { useState } from "react"
import { IconPencil } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Spinner } from "@workspace/ui/components/spinner"

import { SettingsRow } from "@/components/settings/settings-rows"
import {
  lookLogo,
  LookPreview,
  MarkPicker,
} from "@/components/workspaces/mark-picker"
import { useLocalLook } from "@/components/workspaces/use-local-look"
import { useLogoEditor } from "@/components/workspaces/use-logo-editor"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { apiErrorMessage } from "@/lib/api"
import { toast } from "@/lib/toast"
import type { WorkspaceSummary } from "@/lib/workspaces/types"
import {
  useLogoOps,
  useUpdateWorkspace,
} from "@/lib/workspaces/workspace-mutations"

/**
 * "Logo", a row like the others: the current mark on the right and the pencil
 * that opens the picker in a dialog. Without permission to edit, only the mark.
 */
export function LookRow({
  workspace,
  canEdit,
}: {
  workspace: WorkspaceSummary
  canEdit: boolean
}) {
  const [open, setOpen] = useState(false)
  const logo = (
    <WorkspaceLogo
      name={workspace.name}
      logo={workspace.logo}
      mark={workspace.mark}
      size="lg"
    />
  )

  return (
    <SettingsRow
      inline
      label="Logo"
      description={
        canEdit
          ? "Aparece no seletor de workspaces e nos convites."
          : "Só quem pode editar o workspace muda o logo."
      }
    >
      {canEdit ? (
        <>
          <button
            type="button"
            aria-label="Editar logo do workspace"
            onClick={() => setOpen(true)}
            className="shrink-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:active:scale-[0.97] max-sm:p-0.5"
          >
            {logo}
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Editar logo do workspace"
            onClick={() => setOpen(true)}
            className="shrink-0 rounded-lg text-muted-foreground hover:text-foreground max-sm:size-11"
          >
            <IconPencil aria-hidden className="size-4" />
          </Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="sm:max-w-[25rem]">
              <LookDialogBody
                workspace={workspace}
                onClose={() => setOpen(false)}
              />
            </DialogContent>
          </Dialog>
        </>
      ) : (
        logo
      )}
    </SettingsRow>
  )
}

/**
 * The picker, as a draft: choosing only moves the preview (a picture is
 * cropped and kept in memory), and "Salvar" writes it all as one change, so the
 * audit log gets one entry. It mounts fresh on every open.
 */
function LookDialogBody({
  workspace,
  onClose,
}: {
  workspace: WorkspaceSummary
  onClose: () => void
}) {
  const update = useUpdateWorkspace()
  const logoOps = useLogoOps()
  const [saving, setSaving] = useState(false)

  const stored = workspace.logo !== null
  const local = useLocalLook({
    initial: { mark: workspace.mark, useLogo: stored },
    stored: workspace.logo,
  })
  const { look } = local
  const logoEditor = useLogoEditor({
    value: local.value,
    ops: local.ops,
    quiet: true,
    disabled: saving,
  })

  const markChanged =
    look.mark.shape !== workspace.mark.shape ||
    look.mark.palette !== workspace.mark.palette
  const logoDropped = stored && !look.useLogo
  const dirty = markChanged || logoDropped || local.blob !== null

  async function save() {
    setSaving(true)
    try {
      if (markChanged) await update.mutateAsync({ mark: look.mark })
      if (local.blob) {
        await logoOps.upload(local.blob, {
          onProgress: () => undefined,
          signal: new AbortController().signal,
        })
      } else if (logoDropped) {
        await logoOps.remove?.()
      }
      toast.success("Logo atualizado")
      onClose()
    } catch (failure) {
      toast.error(
        apiErrorMessage(failure, "Não foi possível salvar. Tente novamente.")
      )
      setSaving(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-base">Logo do workspace</DialogTitle>
        <DialogDescription>
          Escolha uma forma e uma cor, ou envie o seu logo.
        </DialogDescription>
      </DialogHeader>

      <LookPreview
        size="3xl"
        name={workspace.name}
        logo={lookLogo(look, logoEditor.editor)}
        mark={look.mark}
        className="mx-auto"
      />

      <MarkPicker
        quiet
        look={look}
        onLookChange={local.setLook}
        name={workspace.name}
        logoEditor={logoEditor}
        disabled={saving}
      />

      <DialogFooter className="max-sm:gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={onClose}
          className="max-sm:h-11"
        >
          Cancelar
        </Button>
        <Button
          type="button"
          disabled={saving || !dirty}
          aria-busy={saving}
          onClick={() => void save()}
          className="max-sm:h-11"
        >
          {saving ? <Spinner aria-hidden /> : null}
          Salvar
        </Button>
      </DialogFooter>
    </>
  )
}
