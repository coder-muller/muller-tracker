import { useState } from "react"

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"

import { ConfirmWithCodeDialog } from "@/components/workspaces/confirm-with-code-dialog"
import { SettingsSection } from "@/components/workspaces/settings-section"
import { apiErrorMessage } from "@/lib/api"
import {
  useDeleteWorkspace,
  useLeaveWorkspace,
} from "@/lib/workspaces/workspace-mutations"
import { toast } from "@/lib/toast"

/** Owner only: deletes the workspace for everyone, after name and e-mailed code. */
export function DangerZone({ workspaceName }: { workspaceName: string }) {
  const [open, setOpen] = useState(false)
  const deleteWorkspace = useDeleteWorkspace()

  return (
    <>
      <SettingsSection
        tone="danger"
        heading="Zona de perigo"
        title="Excluir workspace"
        description="Remove o workspace com os membros e os convites. Não dá para desfazer."
        footer={
          <Button
            type="button"
            variant="destructive"
            size="lg"
            className="h-11 rounded-lg sm:h-8 sm:px-3"
            onClick={() => setOpen(true)}
          >
            Excluir workspace
          </Button>
        }
      />
      <ConfirmWithCodeDialog
        open={open}
        onOpenChange={setOpen}
        action="delete-workspace"
        title={`Excluir o workspace ${workspaceName}?`}
        description="Todos os membros perdem o acesso, e os convites do workspace são removidos para sempre."
        confirmLabel="Excluir workspace"
        confirmName={{
          expected: workspaceName,
          label: `Digite "${workspaceName}" para confirmar`,
        }}
        onConfirm={async ({ proof, confirmName }) => {
          await deleteWorkspace.mutateAsync({
            confirmName: confirmName ?? workspaceName,
            ...proof,
          })
          toast.success("Workspace excluído.")
        }}
      />
    </>
  )
}

/** Everyone but the owner: leave the workspace, after a plain confirmation. */
export function LeaveSection({ workspaceName }: { workspaceName: string }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const leave = useLeaveWorkspace()

  async function confirm() {
    setError(null)
    try {
      await leave.mutateAsync()
      setOpen(false)
      toast.success(`Você saiu de ${workspaceName}.`)
    } catch (failure) {
      setError(
        apiErrorMessage(failure, "Não foi possível sair. Tente novamente.")
      )
    }
  }

  return (
    <>
      <SettingsSection
        heading="Zona de perigo"
        title="Sair do workspace"
        description="Você perde o acesso a este workspace. Para voltar, alguém precisa convidar você de novo."
        footer={
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-11 rounded-lg text-destructive hover:text-destructive sm:h-8 sm:px-3"
            onClick={() => {
              setError(null)
              setOpen(true)
            }}
          >
            Sair do workspace
          </Button>
        }
      />
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!leave.isPending) setOpen(next)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair de {workspaceName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Você perde o acesso ao workspace agora. Para voltar, será preciso
              um novo convite.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-11 rounded-lg sm:h-8 sm:px-3"
              disabled={leave.isPending}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="lg"
              className="h-11 rounded-lg sm:h-8 sm:px-3"
              disabled={leave.isPending}
              aria-busy={leave.isPending || undefined}
              onClick={() => void confirm()}
            >
              {leave.isPending ? (
                <Spinner role="presentation" aria-hidden />
              ) : null}
              Sair do workspace
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
