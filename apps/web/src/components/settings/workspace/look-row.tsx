import { useState } from "react"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"

import {
  lookLogo,
  LookPreview,
  MarkPicker,
  type WorkspaceLook,
} from "@/components/workspaces/mark-picker"
import { useLogoEditor } from "@/components/workspaces/use-logo-editor"
import { apiErrorMessage } from "@/lib/api"
import { toast } from "@/lib/toast"
import type { WorkspaceSummary } from "@/lib/workspaces/types"
import {
  useLogoOps,
  useUpdateWorkspace,
} from "@/lib/workspaces/workspace-mutations"

/**
 * The workspace's look, edited in place: the same picker as onboarding, with
 * the workspace's name in its "Inicial" tile. Choosing and drawing only change
 * a draft (the preview follows); "Salvar" writes it as one change, so the
 * audit log gets one entry, not one per tap. A picture is the exception: it is
 * cropped and sent as soon as it is saved in the crop, like it always was, and
 * brings its "Desfazer" in the toast.
 */
export function LookRow({ workspace }: { workspace: WorkspaceSummary }) {
  const update = useUpdateWorkspace()
  const logoOps = useLogoOps()
  const [draft, setDraft] = useState<WorkspaceLook | null>(null)
  const [saving, setSaving] = useState(false)

  const stored = workspace.logo !== null
  // Untouched, the row simply follows what is stored.
  const look: WorkspaceLook = draft ?? {
    mark: workspace.mark,
    useLogo: stored,
  }

  const ops = {
    ...logoOps,
    upload: async (...args: Parameters<typeof logoOps.upload>) => {
      const change = await logoOps.upload(...args)
      // A picture just sent is the one the person wants.
      setDraft((current) => (current ? { ...current, useLogo: true } : null))
      return change
    },
  }
  const logoEditor = useLogoEditor({
    value: workspace.logo,
    ops,
    disabled: saving,
  })

  const markChanged =
    look.mark.shape !== workspace.mark.shape ||
    look.mark.palette !== workspace.mark.palette
  const logoDropped = stored && !look.useLogo
  const dirty = markChanged || logoDropped

  async function save() {
    setSaving(true)
    try {
      if (markChanged) await update.mutateAsync({ mark: look.mark })
      if (logoDropped) await logoOps.remove?.()
      setDraft(null)
      toast.success("Marca atualizada")
    } catch (failure) {
      toast.error(
        apiErrorMessage(failure, "Não foi possível salvar. Tente novamente.")
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-5 px-4 py-4 sm:px-5">
      <div className="flex items-center gap-4">
        <LookPreview
          name={workspace.name}
          logo={lookLogo(look, logoEditor.editor)}
          mark={look.mark}
          className="shrink-0"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Logo</p>
          <p className="mt-0.5 max-w-prose text-[13px] text-pretty text-muted-foreground">
            Aparece no seletor de workspaces e nos convites. Escolha uma marca
            ou envie o seu.
          </p>
        </div>
      </div>

      <MarkPicker
        look={look}
        onLookChange={setDraft}
        name={workspace.name}
        logoEditor={logoEditor}
        disabled={saving}
      />

      {dirty ? (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            disabled={saving}
            aria-busy={saving}
            onClick={() => void save()}
            className="animate-pop-in rounded-lg max-sm:h-11"
          >
            {saving ? <Spinner aria-hidden /> : null}
            Salvar
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={() => setDraft(null)}
            className="animate-pop-in rounded-lg max-sm:h-11"
          >
            Descartar
          </Button>
        </div>
      ) : null}
    </div>
  )
}
