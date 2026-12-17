import { useState } from "react"

import { ChangeEmailDialog } from "@/components/account/change-email-dialog"
import { nameFormSchema } from "@/components/account/schemas"
import { ImageField } from "@/components/images/image-field"
import {
  EditableValue,
  InlineTextField,
} from "@/components/settings/inline-text-field"
import { SettingsGroup, SettingsRow } from "@/components/settings/settings-rows"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import { usePhotoOps, useUpdateName } from "@/lib/account/mutations"
import { apiErrorMessage } from "@/lib/api"
import { useSessionUser } from "@/lib/auth/use-session-user"

/** The name rule of the account forms, as a single-value schema. */
const nameSchema = nameFormSchema.shape.name

export function ProfileSection() {
  const user = useSessionUser()

  if (!user) return null

  return <ProfileBody user={user} />
}

/**
 * Who you are, as rows: your identity first (read-only), then the name,
 * edited in place, and the e-mail, whose change is a confirmed flow opened
 * from its pencil.
 */
function ProfileBody({
  user,
}: {
  user: NonNullable<ReturnType<typeof useSessionUser>>
}) {
  const [emailOpen, setEmailOpen] = useState(false)
  const update = useUpdateName()
  const photoOps = usePhotoOps()

  return (
    <SettingsGroup heading="Perfil">
      <SettingsRow>
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <MemberAvatar
            name={user.name}
            image={user.image}
            className="size-11 text-sm"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-[13px] text-muted-foreground">
              {user.email}
            </p>
          </div>
        </div>
      </SettingsRow>
      <ImageField
        kind="user"
        name={user.name}
        value={user.image ?? null}
        ops={photoOps}
        className="px-4 py-4 sm:px-5"
      />
      <SettingsRow
        label="Nome"
        description="Como você aparece para as pessoas dos seus workspaces."
      >
        <InlineTextField
          label="Nome"
          value={user.name}
          schema={nameSchema}
          autoComplete="name"
          maxLength={64}
          onSave={async (name) => {
            try {
              await update.mutateAsync({ name })
            } catch (failure) {
              throw new Error(
                apiErrorMessage(
                  failure,
                  "Não foi possível salvar o nome. Tente novamente."
                ),
                { cause: failure }
              )
            }
          }}
        />
      </SettingsRow>
      <SettingsRow
        label="E-mail"
        description="Para trocar, confirmamos o atual e o novo por código."
      >
        <EditableValue
          label="E-mail"
          value={user.email}
          editLabel="Alterar e-mail"
          onEdit={() => setEmailOpen(true)}
        />
      </SettingsRow>

      <ChangeEmailDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        currentEmail={user.email}
      />
    </SettingsGroup>
  )
}
