import { Suspense, useEffect, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { IconSelector } from "@tabler/icons-react"

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { Skeleton } from "@workspace/ui/components/skeleton"

import {
  LazyCreateWorkspaceDialog,
  preloadCreateWorkspaceDialog,
} from "@/components/shell/lazy-create-workspace-dialog"
import {
  LazyWorkspaceSwitcherPanel,
  preloadWorkspaceSwitcherPanel,
} from "@/components/shell/lazy-workspace-switcher-panel"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { markFromRow } from "@/components/workspaces/workspace-mark"
import { apiErrorMessage } from "@/lib/api"
import { whenIdle } from "@/lib/idle"
import { useCurrentWorkspace, useMyWorkspaces } from "@/lib/workspaces/queries"
import { useSetActiveWorkspace } from "@/lib/workspaces/workspace-mutations"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"
import { toast } from "@/lib/toast"

/**
 * The workspace you are in, beside the brand, and the way to another one. The
 * trigger is just the workspace (logo and name) with a quiet chevron; the panel
 * searches, lists the workspaces with a check on the current one, and keeps the
 * two workspace actions (create one, open its settings) in its footer.
 */
function preloadSwitcher() {
  preloadWorkspaceSwitcherPanel()
  preloadCreateWorkspaceDialog()
}

export function WorkspaceSwitcher() {
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  // The dialog's code loads after first paint, and on intent below.
  useEffect(
    () =>
      whenIdle(() => {
        preloadWorkspaceSwitcherPanel()
        preloadCreateWorkspaceDialog()
      }),
    []
  )
  const navigate = useNavigate()
  const activeId = useActiveWorkspaceId()
  const current = useCurrentWorkspace()
  const workspaces = useMyWorkspaces()
  const setActive = useSetActiveWorkspace()

  const known = workspaces.data?.find((workspace) => workspace.id === activeId)
  const name = current.data?.workspace.name ?? known?.name
  const logo = current.data ? current.data.workspace.logo : known?.logo
  const mark = current.data
    ? current.data.workspace.mark
    : markFromRow(known ?? {})
  // Only the owner holds a position of its own; everyone else is just a member.
  const role = current.data?.me.isOwner
    ? current.data.workspace.ownerLabel
    : null

  async function select(workspaceId: string) {
    setOpen(false)
    if (workspaceId === activeId) return

    try {
      await setActive.mutateAsync({ workspaceId })
      await navigate({ to: "/inbox" })
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível trocar de workspace. Tente novamente."
        )
      )
    }
  }

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) preloadSwitcher()
          setOpen(next)
        }}
      >
        <PopoverTrigger
          onPointerEnter={preloadSwitcher}
          onFocus={preloadSwitcher}
          aria-label={
            name
              ? `Workspace atual: ${name}. Trocar de workspace`
              : "Trocar de workspace"
          }
          className="flex h-9 min-w-0 items-center gap-2 rounded-lg pr-1.5 pl-1.5 text-sm font-medium transition-[background-color] duration-150 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-[popup-open]:bg-muted max-sm:h-11"
        >
          {name ? (
            <WorkspaceLogo name={name} logo={logo} mark={mark} size="xs" />
          ) : (
            <Skeleton className="size-5 shrink-0 rounded-md" />
          )}
          {name ? (
            <span className="truncate">{name}</span>
          ) : (
            <Skeleton className="h-4 w-24" />
          )}
          <IconSelector
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground"
          />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={8}
          className="w-80 max-w-[calc(100vw-1.5rem)] gap-0 overflow-hidden rounded-xl p-0"
        >
          <Suspense fallback={null}>
            <LazyWorkspaceSwitcherPanel
              workspaces={workspaces.data}
              activeId={activeId}
              role={role}
              onSelect={(workspaceId) => void select(workspaceId)}
              onCreate={() => {
                setOpen(false)
                setCreating(true)
              }}
              onSettings={() => {
                setOpen(false)
                void navigate({ to: "/settings/workspace" })
              }}
            />
          </Suspense>
        </PopoverContent>
      </Popover>
      <Suspense fallback={null}>
        <LazyCreateWorkspaceDialog open={creating} onOpenChange={setCreating} />
      </Suspense>
    </>
  )
}
