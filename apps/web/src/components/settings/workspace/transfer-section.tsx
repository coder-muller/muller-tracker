import { useEffect } from "react"
import { getRouteApi } from "@tanstack/react-router"

import { Button } from "@workspace/ui/components/button"

import { SettingsSection } from "@/components/workspaces/settings-section"
import { useWorkspaceMembers } from "@/lib/workspaces/queries"

const route = getRouteApi("/_authed/_shell/settings/workspace")

/**
 * The card that starts a transfer. The flow itself lives on the page, outside
 * the owner-only part: finishing a transfer makes me stop being the owner,
 * and the flow must still close (and return focus) instead of vanishing.
 */
export function TransferSection({
  ownerLabel,
  onStart,
}: {
  /** The owner position's label, as the workspace names it. */
  ownerLabel: string
  /** Opens the transfer flow, with a member already chosen or none. */
  onStart: (memberId: string | null) => void
}) {
  const navigate = route.useNavigate()
  const { transferTo } = route.useSearch()
  const membersQuery = useWorkspaceMembers()

  const candidates = (membersQuery.data?.members ?? []).filter(
    (member) => !member.isOwner && !member.isMe
  )

  // `?transferTo=<memberId>`: open with that member chosen, once the members
  // are known. The param is dropped once handled, so a reload or going back
  // does not reopen it. The flow lives on the page, so it opens from here.
  const ready = Boolean(transferTo && membersQuery.data)
  const valid = candidates.some((member) => member.id === transferTo)
  useEffect(() => {
    if (!ready || !transferTo) return
    if (valid) onStart(transferTo)
    void navigate({ search: {}, replace: true })
  }, [ready, valid, transferTo, onStart, navigate])

  const canTransfer = candidates.length > 0
  const owner = ownerLabel.toLocaleLowerCase("pt-BR")

  return (
    <SettingsSection
      heading="Propriedade"
      title="Transferir propriedade"
      description={`Passe o workspace para outro membro, que passa a ser ${owner}. Você escolhe se continua nele com acesso total ou se sai.`}
      note={
        membersQuery.isError ? (
          <span id="transfer-hint" role="alert">
            Não foi possível carregar os membros.{" "}
            <button
              type="button"
              className="rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => void membersQuery.refetch()}
            >
              Tentar de novo
            </button>
          </span>
        ) : !membersQuery.isPending && !canTransfer ? (
          <span id="transfer-hint">
            Convide alguém para o workspace antes de transferir.
          </span>
        ) : null
      }
      footer={
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-11 rounded-lg sm:h-8 sm:px-3"
          disabled={!canTransfer}
          aria-describedby={canTransfer ? undefined : "transfer-hint"}
          onClick={() => onStart(null)}
        >
          Transferir propriedade
        </Button>
      }
    />
  )
}
