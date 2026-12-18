import { useState, type FormEvent } from "react"
import {
  AGENT_KEY_NAME_MAX,
  AGENT_KEY_NAME_MIN,
  defaultAgentAvatar,
  type AgentAvatar as Avatar,
} from "api/tasks-shared"
import { IconCheck, IconCopy } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Spinner } from "@workspace/ui/components/spinner"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { AgentAppearance } from "@/components/agents/agent-avatar-picker"
import { SettingsSection } from "@/components/workspaces/settings-section"
import { apiErrorMessage } from "@/lib/api"
import { useCreateAgentKey } from "@/lib/agents/queries"
import { useCan } from "@/lib/workspaces/queries"
import { toast } from "@/lib/toast"

function claudeCodeCommand(origin: string, key: string) {
  return `claude mcp add --transport http muller-tracker ${origin}/api/mcp --header "Authorization: Bearer ${key}"`
}

function codexSetup(origin: string, key: string) {
  return `# 1. no terminal
export MULLER_TRACKER_KEY="${key}"

# 2. em ~/.codex/config.toml
[mcp_servers.muller-tracker]
url = "${origin}/api/mcp"
bearer_token_env_var = "MULLER_TRACKER_KEY"`
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie à mão.")
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => void copy()}
      className="shrink-0 gap-1.5"
    >
      {copied ? (
        <IconCheck className="size-4" />
      ) : (
        <IconCopy className="size-4" />
      )}
      {copied ? "Copiado" : label}
    </Button>
  )
}

function Snippet({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium">{title}</h3>
        <CopyButton text={text} label="Copiar" />
      </div>
      <pre className="overflow-x-auto rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-[12px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
        {text}
      </pre>
    </div>
  )
}

/**
 * Makes a key and shows it once, with the ready-to-paste setup for each
 * agent. The key lives only in this component's state: closing the card (or
 * leaving the page) is the last time it can be copied.
 */
export function CreateAgentKey() {
  const allowed = useCan("agent", "create")
  const create = useCreateAgentKey()
  const [name, setName] = useState("")
  // What the person picked; until then the look follows the name.
  const [picked, setPicked] = useState<Avatar | null>(null)
  const [created, setCreated] = useState<{
    name: string
    key: string
    avatar: Avatar
  } | null>(null)
  const trimmed = name.trim()
  const avatar = picked ?? defaultAgentAvatar(trimmed || "Agente")
  const valid =
    trimmed.length >= AGENT_KEY_NAME_MIN && trimmed.length <= AGENT_KEY_NAME_MAX

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || create.isPending) return
    try {
      const result = await create.mutateAsync({
        name: trimmed,
        ...(picked ? { avatar: picked } : {}),
      })
      setCreated({ name: result.name, key: result.key, avatar: result.avatar })
      setPicked(null)
      setName("")
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível criar a chave. Tente novamente."
        )
      )
    }
  }

  const origin = window.location.origin

  if (!allowed) {
    return (
      <SettingsSection heading="Nova chave" title="Conecte um agente">
        <p className="px-4 py-4 text-[13px] text-pretty text-muted-foreground sm:px-5">
          Você não tem permissão para criar chaves de agente. Peça a quem
          administra o workspace.
        </p>
      </SettingsSection>
    )
  }

  return (
    <SettingsSection heading="Nova chave" title="Conecte um agente">
      <form onSubmit={submit} className="flex flex-col gap-3 px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <AgentAvatar name={trimmed || "Agente"} avatar={avatar} size={40} />
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={AGENT_KEY_NAME_MAX}
            placeholder="Claude Code no Mac"
            aria-label="Nome do agente"
            aria-describedby="agent-name-help"
            autoComplete="off"
            enterKeyHint="done"
            className="min-w-0 flex-1 text-base md:text-sm"
          />
          <Button type="submit" disabled={!valid || create.isPending}>
            {create.isPending ? <Spinner aria-hidden /> : null}
            Criar chave
          </Button>
        </div>
        <p id="agent-name-help" className="text-xs text-muted-foreground">
          O nome e a aparência aparecem no histórico das tarefas. A chave vê só
          os projetos que você vê.
        </p>
        <AgentAppearance
          name={trimmed}
          value={avatar}
          onChange={setPicked}
          disabled={create.isPending}
        />
      </form>
      {created ? (
        <section
          className="flex flex-col gap-5 border-t px-4 py-4 sm:px-5"
          aria-label="Chave criada"
        >
          <div className="flex items-start gap-3">
            <AgentAvatar
              name={created.name}
              avatar={created.avatar}
              size={32}
            />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-sm font-medium">
                Chave de {created.name}: copie agora
              </p>
              <p className="text-[13px] text-pretty text-muted-foreground">
                Esta chave aparece só desta vez. Se perder, revogue e crie
                outra.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg border bg-muted/40 px-3 py-2 font-mono text-[12px] [overflow-wrap:anywhere] select-all">
              {created.key}
            </code>
            <CopyButton text={created.key} label="Copiar chave" />
          </div>
          <Snippet
            title="Claude Code"
            text={claudeCodeCommand(origin, created.key)}
          />
          <Snippet title="Codex" text={codexSetup(origin, created.key)} />
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => setCreated(null)}>
              Já copiei
            </Button>
          </div>
        </section>
      ) : null}
    </SettingsSection>
  )
}
