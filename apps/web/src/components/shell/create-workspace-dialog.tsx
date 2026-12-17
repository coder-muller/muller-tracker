import { useNavigate } from "@tanstack/react-router"
import { toast } from "@/lib/toast"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { CreateWorkspaceForm } from "@/components/workspaces/create-workspace-form"

/** "Criar workspace" from the switcher: the new workspace opens at once. */
export function CreateWorkspaceDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-6 sm:max-w-md"
        // The logo button comes first in the form, but the name is what you
        // type first; a touch screen keeps the default (no keyboard pop-up).
        initialFocus={(type) =>
          type === "touch" ? null : document.getElementById("workspace-name")
        }
      >
        <DialogHeader>
          <DialogTitle className="text-base">Criar workspace</DialogTitle>
          <DialogDescription>
            Reúna as pessoas e as tarefas de um grupo, como uma família ou uma
            equipe.
          </DialogDescription>
        </DialogHeader>
        <CreateWorkspaceForm
          onCancel={() => onOpenChange(false)}
          onCreated={async () => {
            onOpenChange(false)
            toast.success("Workspace criado")
            await navigate({ to: "/inbox" })
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
