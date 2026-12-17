import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"

import { apiErrorMessage } from "@/lib/api"
import { useArchiveProject } from "@/lib/tasks/mutations"
import type { Project } from "@/lib/tasks/shared"
import { toast } from "@/lib/toast"

/** Asks before a project leaves the Trilho (its tasks are kept, not deleted). */
export function ArchiveProjectDialog({
  project,
  onOpenChange,
  onArchived,
}: {
  project: Project | null
  onOpenChange: (open: boolean) => void
  onArchived: (project: Project) => void
}) {
  const archive = useArchiveProject()

  async function confirm() {
    if (!project) return
    try {
      await archive.mutateAsync(project.id)
      onOpenChange(false)
      toast.success(`${project.name} foi arquivado`)
      onArchived(project)
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível arquivar o projeto. Tente novamente."
        )
      )
    }
  }

  return (
    <AlertDialog open={project !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {project ? `Arquivar ${project.name}?` : null}
          </AlertDialogTitle>
          <AlertDialogDescription>
            O projeto e as tarefas dele saem da lista. Nada é apagado, mas o app
            ainda não permite desarquivar.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={archive.isPending}>
            Cancelar
          </AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={archive.isPending}
            onClick={() => void confirm()}
          >
            {archive.isPending ? <Spinner aria-hidden /> : null}
            Arquivar
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
