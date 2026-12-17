import { OWNER_LABEL_MAX } from "api/workspaces-shared"

import { ImageField } from "@/components/images/image-field"
import { InlineTextField } from "@/components/settings/inline-text-field"
import { SettingsGroup, SettingsRow } from "@/components/settings/settings-rows"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { apiErrorMessage } from "@/lib/api"
import { ownerLabelSchema, workspaceNameSchema } from "@/lib/workspaces/schemas"
import {
  useLogoOps,
  useRenameOwnerLabel,
  useUpdateWorkspace,
} from "@/lib/workspaces/workspace-mutations"
import type { WorkspaceSummary } from "@/lib/workspaces/types"

/** A save that fails surfaces the API's pt-BR reason, not a stack. */
function asSaveError(failure: unknown) {
  return new Error(
    apiErrorMessage(failure, "Não foi possível salvar. Tente novamente."),
    { cause: failure }
  )
}

/**
 * The workspace's logo and name, as two rows that edit in place. The logo is a
 * picture to send (cropped here), a drawn one or none, and every change
 * brings a way back in its toast; the name saves on Enter, on the check, or
 * when the field is left. Without permission to edit, both are only shown.
 */
export function GeneralSection({
  workspace,
  canEdit,
  isOwner,
}: {
  workspace: WorkspaceSummary & { ownerLabel: string }
  canEdit: boolean
  isOwner: boolean
}) {
  const update = useUpdateWorkspace()
  const renameOwner = useRenameOwnerLabel()
  const logoOps = useLogoOps()

  return (
    <SettingsGroup heading="Workspace">
      {canEdit ? (
        <ImageField
          kind="workspace"
          name={workspace.name}
          value={workspace.logo ?? null}
          ops={logoOps}
          className="px-4 py-4 sm:px-5"
        />
      ) : (
        <SettingsRow
          inline
          label="Logo"
          description="Aparece no seletor de workspaces e nos convites."
        >
          <WorkspaceLogo
            name={workspace.name}
            logo={workspace.logo}
            size="lg"
          />
        </SettingsRow>
      )}
      <SettingsRow
        label="Nome"
        description={
          canEdit
            ? "Como as pessoas encontram o workspace."
            : "Só quem pode editar o workspace muda o nome."
        }
      >
        <InlineTextField
          label="Nome do workspace"
          value={workspace.name}
          schema={workspaceNameSchema}
          readOnly={!canEdit}
          maxLength={60}
          onSave={async (name) => {
            try {
              await update.mutateAsync({ name })
            } catch (failure) {
              throw asSaveError(failure)
            }
          }}
        />
      </SettingsRow>
      {isOwner ? (
        <SettingsRow
          label="Nome do dono"
          description="Como a posição de quem é dono do workspace aparece para todos."
        >
          <InlineTextField
            label="Nome do dono"
            value={workspace.ownerLabel}
            schema={ownerLabelSchema}
            maxLength={OWNER_LABEL_MAX}
            onSave={async (label) => {
              try {
                await renameOwner.mutateAsync({ label })
              } catch (failure) {
                throw asSaveError(failure)
              }
            }}
          />
        </SettingsRow>
      ) : null}
    </SettingsGroup>
  )
}
