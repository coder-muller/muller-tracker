import type { RefObject } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Spinner } from "@workspace/ui/components/spinner"

import type { WorkspaceMember } from "@/lib/workspaces/types"

export type Confirmation =
  | { kind: "remove"; member: WorkspaceMember }
  | { kind: "leave"; workspaceName: string }

/**
 * Asks before the two actions that take someone out of the workspace. Removing
 * closes at once (the row collapses, and the call can fail with a toast);
 * leaving stays open with a spinner, because success moves me elsewhere.
 */
export function ConfirmDialog({
  confirmation,
  open,
  pending,
  finalFocus,
  onOpenChange,
  onConfirm,
}: {
  confirmation: Confirmation | null
  open: boolean
  pending: boolean
  /** Where focus lands after closing: the removed row's trigger is gone. */
  finalFocus: RefObject<HTMLElement | null>
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  const isLeave = confirmation?.kind === "leave"

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {confirmation?.kind === "remove"
              ? `Remover ${confirmation.member.name} do workspace?`
              : confirmation
                ? `Sair de ${confirmation.workspaceName}?`
                : null}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isLeave
              ? "Você perde o acesso a este workspace. Para voltar, alguém precisa convidar você de novo."
              : "Essa pessoa perde o acesso a este workspace na hora. Você pode convidá-la de novo depois."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={pending}
            size="lg"
            className="h-11 rounded-lg sm:h-10"
          >
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            size="lg"
            className="h-11 rounded-lg sm:h-10"
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={onConfirm}
          >
            {pending ? <Spinner aria-hidden /> : null}
            {isLeave ? "Sair do workspace" : "Remover"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
