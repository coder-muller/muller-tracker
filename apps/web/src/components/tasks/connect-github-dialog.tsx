import { useState } from "react"
import { IconBrandGithub } from "@tabler/icons-react"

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

import { apiErrorMessage } from "@/lib/api"
import { startConnect } from "@/lib/github/api"
import { returnToOf } from "@/lib/github/return"
import { toast } from "@/lib/toast"

/**
 * "Conecte o GitHub para fazer merge": the merge goes out in the person's own
 * name, so it needs their GitHub account. Connecting sends the browser to
 * GitHub and back to this very page.
 */
export function ConnectGithubDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [pending, setPending] = useState(false)

  async function connect() {
    setPending(true)
    try {
      const url = await startConnect(returnToOf(window.location))
      window.location.assign(url)
    } catch (error) {
      setPending(false)
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível abrir o GitHub. Tente de novo."
        )
      )
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <span className="mb-1 grid size-9 place-items-center rounded-[10px] bg-foreground text-background">
            <IconBrandGithub aria-hidden className="size-5" />
          </span>
          <DialogTitle>Conecte o GitHub para fazer merge</DialogTitle>
          <DialogDescription className="text-pretty">
            O merge sai em seu nome, com as suas permissões no repositório. Você
            conecta uma vez e pode desconectar em Conta.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Agora não
          </Button>
          <Button onClick={() => void connect()} disabled={pending}>
            {pending ? (
              <Spinner className="size-3.5" />
            ) : (
              <IconBrandGithub aria-hidden />
            )}
            Conectar GitHub
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
