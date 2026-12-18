import { useState } from "react"
import { IconPencil } from "@tabler/icons-react"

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
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { AgentRowEditor } from "@/components/settings/agents/agent-row-editor"
import { SettingsSection } from "@/components/workspaces/settings-section"
import { apiErrorMessage } from "@/lib/api"
import { useAgentKeys, useRevokeAgentKey } from "@/lib/agents/queries"
import { clientName } from "@/lib/agents/avatar"
import { relativeTime } from "@/lib/tasks/format"
import { useCan, useCurrentWorkspace } from "@/lib/workspaces/queries"
import { toast } from "@/lib/toast"

type AgentKey = NonNullable<ReturnType<typeof useAgentKeys>["data"]>[number]

function dateOf(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

/** The keys: name, when made, when last used, and a confirmed Revogar. */
export function AgentKeysList() {
  const keys = useAgentKeys()
  const revoke = useRevokeAgentKey()
  const isOwner = useCurrentWorkspace().data?.me.isOwner ?? false
  const canCreate = useCan("agent", "create")
  const [revoking, setRevoking] = useState<AgentKey | null>(null)
  const [editing, setEditing] = useState<AgentKey | null>(null)

  async function confirm() {
    if (!revoking) return
    try {
      await revoke.mutateAsync(revoking.id)
      toast.success(`${revoking.name} foi revogada`)
      setRevoking(null)
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível revogar a chave. Tente novamente."
        )
      )
    }
  }

  return (
    <SettingsSection heading="Chaves" title="Chaves do workspace">
      {!canCreate ? (
        <p className="border-b px-4 py-3 text-[13px] text-pretty text-muted-foreground sm:px-5">
          Você não pode mais usar chaves de agente: as chaves abaixo continuam
          listadas, mas não funcionam até a permissão voltar. Dá para
          revogá-las.
        </p>
      ) : null}
      {keys.isPending ? (
        <ul className="divide-y" aria-hidden>
          {[0, 1].map((index) => (
            <li key={index} className="flex h-[68px] items-center gap-3 px-5">
              <Skeleton className="size-8 rounded-lg" />
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
            </li>
          ))}
        </ul>
      ) : keys.isError ? (
        <div className="flex items-center gap-3 px-5 py-4 text-[13px] text-muted-foreground">
          Não foi possível carregar as chaves.
          <Button
            variant="outline"
            size="sm"
            onClick={() => void keys.refetch()}
          >
            Tentar de novo
          </Button>
        </div>
      ) : keys.data.length === 0 ? (
        <p className="px-5 py-6 text-center text-[13px] text-muted-foreground">
          Nenhuma chave ainda. Crie uma acima para conectar um agente.
        </p>
      ) : (
        <ul className="divide-y">
          {keys.data.map((key) =>
            editing?.id === key.id ? (
              <li key={key.id} className="px-4 py-3 sm:px-5">
                <AgentRowEditor agent={key} onDone={() => setEditing(null)} />
              </li>
            ) : (
              <li
                key={key.id}
                className="flex items-center gap-3 px-4 py-3 sm:px-5"
              >
                <AgentAvatar name={key.name} avatar={key.avatar} size={32} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    {key.name}
                  </span>
                  {clientName(key.lastClient) ? (
                    <span className="truncate text-xs text-muted-foreground/80">
                      via {clientName(key.lastClient)}
                    </span>
                  ) : null}
                  <span className="truncate text-[13px] text-muted-foreground">
                    Criada em {dateOf(key.createdAt)} ·{" "}
                    {key.lastUsedAt
                      ? `último uso ${relativeTime(key.lastUsedAt)}`
                      : "nunca usada"}
                    {key.mine ? "" : ` · de ${key.ownerName}`}
                  </span>
                </div>
                {key.mine || isOwner ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setEditing(key)}
                    aria-label={`Editar ${key.name}`}
                    className="text-muted-foreground"
                  >
                    <IconPencil className="size-4" />
                  </Button>
                ) : null}
                {key.mine || isOwner ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRevoking(key)}
                    aria-label={`Revogar ${key.name}`}
                  >
                    Revogar
                  </Button>
                ) : null}
              </li>
            )
          )}
        </ul>
      )}

      <AlertDialog
        open={revoking !== null}
        onOpenChange={(open) => (open ? null : setRevoking(null))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {revoking ? `Revogar ${revoking.name}?` : null}
            </AlertDialogTitle>
            <AlertDialogDescription>
              O agente perde o acesso na hora. Uma tarefa que ele estiver
              fazendo volta para A fazer quando a reserva acabar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoke.isPending}>
              Cancelar
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() => void confirm()}
            >
              {revoke.isPending ? <Spinner aria-hidden /> : null}
              Revogar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}
