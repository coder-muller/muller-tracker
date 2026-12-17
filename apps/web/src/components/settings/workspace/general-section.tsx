import { OWNER_LABEL_MAX } from "api/workspaces-shared"

import { InlineTextField } from "@/components/settings/inline-text-field"
import { LookRow } from "@/components/settings/workspace/look-row"
import { SettingsGroup, SettingsRow } from "@/components/settings/settings-rows"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { apiErrorMessage } from "@/lib/api"
import { ownerLabelSchema, workspaceNameSchema } from "@/lib/workspaces/schemas"
import {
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
 * The workspace's logo and name. The logo is a drawn mark (a shape and a
 * palette) or a picture to send, edited with the same picker as onboarding
 * and saved as one change; the name saves on Enter, on the check, or when the
 * field is left. Without permission to edit, both are only shown.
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

  return (
    <SettingsGroup heading="Workspace">
      {canEdit ? (
        <LookRow workspace={workspace} />
      ) : (
        <SettingsRow
          inline
          label="Logo"
          description="Aparece no seletor de workspaces e nos convites."
        >
          <WorkspaceLogo
            name={workspace.name}
            logo={workspace.logo}
            mark={workspace.mark}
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
