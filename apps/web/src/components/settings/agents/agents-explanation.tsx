import { LEASE_MINUTES } from "api/tasks-shared"

import { SettingsSection } from "@/components/workspaces/settings-section"

/** How the flow works, in plain words, for the person who will review the work. */
export function AgentsExplanation() {
  return (
    <SettingsSection
      heading="Como funciona"
      title="O agente trabalha, você decide"
      description="Cada chave dá a um agente o mesmo acesso que você tem às tarefas, e nada além disso."
    >
      <ol className="flex list-decimal flex-col gap-2.5 px-5 py-4 pl-9 text-[13px] text-pretty text-muted-foreground marker:text-muted-foreground/70">
        <li>
          O agente escolhe uma tarefa em{" "}
          <b className="text-foreground">A fazer</b> e a pega. Ela passa para{" "}
          <b className="text-foreground">Em andamento</b>.
        </li>
        <li>
          Pegar uma tarefa a reserva por{" "}
          <b className="text-foreground">{LEASE_MINUTES} minutos</b>. Enquanto
          trabalha, o agente avisa que continua ali, e a reserva é renovada. Se
          passar esse tempo sem sinal, a tarefa volta para{" "}
          <b className="text-foreground">A fazer</b> e outro agente pode
          pegá-la.
        </li>
        <li>
          Ao terminar, o agente abre um PR no GitHub e entrega a tarefa em{" "}
          <b className="text-foreground">Para revisar</b>.
        </li>
        <li>
          Você aprova ou devolve com um comentário. O agente lê esse comentário
          antes de recomeçar. Depois de aprovada, faça o merge no GitHub e
          marque a tarefa como concluída.
        </li>
      </ol>
    </SettingsSection>
  )
}
