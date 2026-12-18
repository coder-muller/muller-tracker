import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@workspace/ui/components/dialog"

import { Kbd } from "@/components/tasks/glyphs"

const SHORTCUTS: [string, string][] = [
  ["C", "Nova tarefa"],
  ["P", "Novo projeto"],
  ["/", "Buscar nas tarefas"],
  ["F", "Filtros da lista"],
  ["J / K", "Próxima / anterior"],
  ["S", "Mudar o status"],
  ["H", "Histórico da tarefa"],
  ["⌘1–9", "Trocar de projeto"],
  ["⌘0", "Todos os projetos"],
  ["⌘⇧,", "Configurações"],
  ["[", "Recolher os projetos"],
  ["Esc", "Voltar"],
  ["⌘↵", "Criar, comentar, devolver, aprovar"],
  ["⌘⇧↵", "Aprovar e fazer merge"],
  ["?", "Esta ajuda"],
]

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogTitle>Atalhos</DialogTitle>
        <DialogDescription className="sr-only">
          Atalhos de teclado do Tracker
        </DialogDescription>
        <ul className="flex flex-col gap-2.5 text-sm">
          {SHORTCUTS.map(([keys, label]) => (
            <li key={keys} className="flex items-center justify-between">
              <span className="text-muted-foreground">{label}</span>
              <Kbd>{keys}</Kbd>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
