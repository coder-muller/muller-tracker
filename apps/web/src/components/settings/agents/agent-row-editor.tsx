import { useState, type FormEvent } from "react"
import {
  AGENT_KEY_NAME_MAX,
  AGENT_KEY_NAME_MIN,
  type AgentAvatar as Avatar,
} from "api/tasks-shared"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Spinner } from "@workspace/ui/components/spinner"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { AgentAppearance } from "@/components/agents/agent-avatar-picker"
import { apiErrorMessage } from "@/lib/api"
import { useUpdateAgentKey } from "@/lib/agents/queries"
import { toast } from "@/lib/toast"

/**
 * Edits an agent where it stands, in its own row: the same compact block as
 * "Nova chave", with Salvar and Cancelar in place of "Criar chave".
 */
export function AgentRowEditor({
  agent,
  onDone,
}: {
  agent: { id: string; name: string; avatar: Avatar }
  onDone: () => void
}) {
  const update = useUpdateAgentKey()
  const [name, setName] = useState(agent.name)
  const [avatar, setAvatar] = useState(agent.avatar)
  const trimmed = name.trim()
  const valid =
    trimmed.length >= AGENT_KEY_NAME_MIN && trimmed.length <= AGENT_KEY_NAME_MAX

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || update.isPending) return
    try {
      await update.mutateAsync({ id: agent.id, name: trimmed, avatar })
      toast.success("Agente atualizado")
      onDone()
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível salvar o agente. Tente novamente."
        )
      )
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <AgentAvatar name={trimmed || "Agente"} avatar={avatar} size={40} />
        <Input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just chose to edit
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") onDone()
          }}
          maxLength={AGENT_KEY_NAME_MAX}
          aria-label="Nome do agente"
          autoComplete="off"
          className="min-w-0 flex-1 text-base md:text-sm"
        />
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!valid || update.isPending}>
          {update.isPending ? <Spinner aria-hidden /> : null}
          Salvar
        </Button>
      </div>
      <AgentAppearance
        name={trimmed}
        value={avatar}
        onChange={setAvatar}
        disabled={update.isPending}
      />
    </form>
  )
}
