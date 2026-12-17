import { AgentsExplanation } from "@/components/settings/agents/agents-explanation"
import { AgentKeysList } from "@/components/settings/agents/agent-keys-list"
import { CreateAgentKey } from "@/components/settings/agents/create-agent-key"
import { PageContainer } from "@/components/workspaces/page-container"
import { PageHeader } from "@/components/workspaces/page-header"

/** Settings › Agentes: the keys that let Claude Code, Codex and the like work on tasks. */
export function AgentsPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Agentes"
        description="Chaves para o Claude Code, o Codex e outros agentes pegarem tarefas, trabalharem nelas e entregarem para a sua revisão."
      />
      <AgentsExplanation />
      <CreateAgentKey />
      <AgentKeysList />
    </PageContainer>
  )
}
