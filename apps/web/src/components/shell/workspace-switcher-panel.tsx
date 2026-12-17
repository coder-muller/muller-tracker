import { IconPlus, IconSettings } from "@tabler/icons-react"

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@workspace/ui/components/command"

import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { markFromRow } from "@/components/workspaces/workspace-mark"

/** Shared look of the list rows: one height, one gap, logo then name. */
const ROW = "h-10 gap-2.5 rounded-lg px-2 text-sm max-md:min-h-11"

type SwitcherWorkspace = {
  id: string
  name: string
  logo?: string | null
  /** The two stored halves of the mark, as the list endpoint returns them. */
  markShape?: unknown
  markPalette?: unknown
}

/**
 * What the workspace switcher's popover holds: the search, the workspaces with a
 * check on the current one, and the two workspace actions. Its own chunk (the
 * command list brings its dialog and scroll-lock libraries), loaded after
 * first paint and when the trigger is approached.
 */
export function WorkspaceSwitcherPanel({
  workspaces,
  activeId,
  role,
  onSelect,
  onCreate,
  onSettings,
}: {
  workspaces: SwitcherWorkspace[] | undefined
  activeId: string | null
  role: string | null | undefined
  onSelect: (workspaceId: string) => void
  onCreate: () => void
  onSettings: () => void
}) {
  return (
    <Command>
      <CommandInput
        placeholder="Buscar workspace"
        aria-label="Buscar workspace"
      />
      <CommandList className="max-h-[min(20rem,50svh)]">
        <CommandEmpty>Nenhum workspace com esse nome.</CommandEmpty>
        <CommandGroup heading="Seus workspaces" className="p-1.5">
          {workspaces?.map((workspace) => {
            const active = workspace.id === activeId
            return (
              <CommandItem
                key={workspace.id}
                // The id keeps two workspaces with one name apart.
                value={`${workspace.name} ${workspace.id}`}
                aria-current={active ? "true" : undefined}
                data-checked={active}
                onSelect={() => onSelect(workspace.id)}
                className={ROW}
              >
                <WorkspaceLogo
                  name={workspace.name}
                  logo={workspace.logo}
                  mark={markFromRow(workspace)}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate">
                  {workspace.name}
                </span>
                {/* The item's own check (on the trailing edge) marks
                          the active workspace; the owner label sits just before it. */}
                {active ? (
                  <>
                    {role ? (
                      <span className="text-xs text-muted-foreground">
                        {role}
                      </span>
                    ) : null}
                    <span className="sr-only">(atual)</span>
                  </>
                ) : null}
              </CommandItem>
            )
          })}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup forceMount className="p-1.5">
          <CommandItem
            forceMount
            value="criar workspace novo"
            onSelect={onCreate}
            className={ROW}
          >
            <span className="flex size-6 items-center justify-center text-muted-foreground">
              <IconPlus aria-hidden className="size-4" />
            </span>
            Criar workspace
          </CommandItem>
          <CommandItem
            forceMount
            value="configurações do workspace"
            className={ROW}
            onSelect={onSettings}
          >
            <span className="flex size-6 items-center justify-center text-muted-foreground">
              <IconSettings aria-hidden className="size-4" />
            </span>
            Configurações do workspace
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  )
}
