import { ConfirmWithCodeDialog } from "@/components/workspaces/confirm-with-code-dialog"
import { usePasskeyGrant, useAddPasskey } from "@/lib/account/passkey-mutations"
import { toast } from "@/lib/toast"

/**
 * Adds a passkey in two steps: confirm it is you (an e-mailed code for the
 * first passkey, an existing passkey after that), then the browser's own
 * prompt. Used by the account page and by the nudge.
 */
export function AddPasskeyDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const grant = usePasskeyGrant()
  const add = useAddPasskey()

  return (
    <ConfirmWithCodeDialog
      open={open}
      onOpenChange={onOpenChange}
      action="add-passkey"
      tone="default"
      title="Adicionar um passkey"
      description="Confirme que é você para adicionar um passkey a esta conta."
      confirmLabel="Confirmar"
      onConfirm={({ proof }) => grant.mutateAsync(proof)}
      followUp={{
        title: "Criar o passkey",
        description:
          "Seu navegador vai pedir Touch ID, Face ID ou o bloqueio de tela.",
        label: "Criar passkey",
        run: async () => {
          const created = await add.mutateAsync(undefined)
          if (created) toast.success("Passkey adicionado.")
          return created
        },
      }}
    />
  )
}
