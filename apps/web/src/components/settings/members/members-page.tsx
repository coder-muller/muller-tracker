import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { IconUserPlus } from "@tabler/icons-react"
import { LazyMotion, domMax } from "motion/react"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { PageContainer } from "@/components/workspaces/page-container"
import { PageHeader } from "@/components/workspaces/page-header"
import { apiErrorMessage } from "@/lib/api"
import { whenIdle } from "@/lib/idle"
import { holdsFullAccess, type Viewer } from "@/lib/workspaces/member-access"
import {
  useRemoveMember,
  useUpdateMemberAccess,
} from "@/lib/workspaces/member-mutations"
import {
  useCan,
  useCurrentWorkspace,
  useWorkspaceMembers,
} from "@/lib/workspaces/queries"
import { useLeaveWorkspace } from "@/lib/workspaces/workspace-mutations"
import type { WorkspaceMember } from "@/lib/workspaces/types"
import { toast } from "@/lib/toast"

import { ConfirmDialog, type Confirmation } from "./confirm-dialog"
import { InvitationsSection } from "./invitations-section"
import { InviteDialog } from "./invite-dialog"
import {
  LazyMemberAccessPanel,
  LazyMemberAccessShell,
  LazyTransferFlow,
  preloadMemberParts,
  whenMemberPartsReady,
} from "./lazy-member-parts"
import { MembersSection } from "./members-section"

export function MembersPage() {
  const current = useCurrentWorkspace()
  const membersQuery = useWorkspaceMembers()
  const canInvite = useCan("invitation", "create")
  const canCancelInvites = useCan("invitation", "cancel")
  const canUpdateMembers = useCan("member", "update")
  const canRemoveMembers = useCan("member", "delete")
  const remove = useRemoveMember()
  const leave = useLeaveWorkspace()
  const access = useUpdateMemberAccess()

  const listRef = useRef<HTMLUListElement>(null)
  // Row buttons by member id: focus returns to the row a panel came from.
  const rowButtons = useRef(new Map<string, HTMLButtonElement>())
  // Where focus lands when the confirmation closes; set before it does.
  const focusTarget = useRef<HTMLElement | null>(null)
  // Ids being removed: the dialog stays mounted while it exits, so a second
  // click on "Remover" in that window must not send a second request.
  const removing = useRef(new Set<string>())
  const [inviting, setInviting] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  // Members I removed collapse at once; they return only if the call fails.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  // The panel keeps showing its member while it closes, so the content does
  // not vanish mid-exit; `panelOpen` drives the container.
  const [panelMemberId, setPanelMemberId] = useState<string | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  // The transfer flow outlives the panel it was started from.
  const [transferTo, setTransferTo] = useState<string | null>(null)
  const [transferOpen, setTransferOpen] = useState(false)

  const me = current.data?.me
  const data = membersQuery.data
  const viewer: Viewer | null = me
    ? {
        isOwner: me.isOwner,
        seesAllProjects: me.seesAllProjects,
        permissions: me.permissions,
      }
    : null
  const canGiveFull = viewer ? holdsFullAccess(viewer) : false

  const registerButton = useCallback(
    (id: string, node: HTMLButtonElement | null) => {
      if (node) rowButtons.current.set(id, node)
      else rowButtons.current.delete(id)
    },
    []
  )

  // The panel and the transfer flow load after first paint and on intent, so
  // the first open finds them in memory and animates as a bundled one would.
  const [partsMounted, setPartsMounted] = useState(false)
  useEffect(
    () =>
      whenIdle(() => {
        preloadMemberParts()
        setPartsMounted(true)
      }),
    []
  )

  const openPanel = useCallback((id: string) => {
    // Opens at once when the code is there; else right after it arrives.
    whenMemberPartsReady(() => {
      setPanelMemberId(id)
      setPanelOpen(true)
    })
  }, [])

  /** Asks to confirm; focus comes back to the row it was asked from. */
  function ask(next: Confirmation, fromMemberId: string) {
    focusTarget.current =
      rowButtons.current.get(fromMemberId) ?? listRef.current
    setConfirmation(next)
    setConfirmOpen(true)
  }

  /** The next row, else the previous one, else the section heading. */
  function focusAfterRemoving(member: WorkspaceMember) {
    const ids = (data?.members ?? [])
      .filter((item) => !removed.has(item.id))
      .map((item) => item.id)
    const index = ids.indexOf(member.id)
    const neighbourId = ids[index + 1] ?? (index > 0 ? ids[index - 1] : null)
    const neighbour = neighbourId
      ? rowButtons.current.get(neighbourId)
      : undefined

    focusTarget.current =
      neighbour ??
      listRef.current?.closest("section")?.querySelector("h2") ??
      listRef.current
  }

  async function removeMember(member: WorkspaceMember) {
    if (removing.current.has(member.id)) return
    removing.current.add(member.id)

    focusAfterRemoving(member)
    setConfirmOpen(false)
    setRemoved((set) => new Set(set).add(member.id))

    try {
      await remove.mutateAsync({ memberId: member.id })
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          `Não foi possível remover ${member.name}. Tente novamente.`
        )
      )
    } finally {
      removing.current.delete(member.id)
      setRemoved((set) => {
        const next = new Set(set)
        next.delete(member.id)
        return next
      })
    }
  }

  async function leaveWorkspace(workspaceName: string) {
    try {
      await leave.mutateAsync()
    } catch (error) {
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível sair do workspace. Tente de novo."
        )
      )
      return
    }

    setConfirmOpen(false)
    toast(`Você saiu de ${workspaceName}.`)
  }

  function confirm() {
    if (confirmation?.kind === "remove") {
      void removeMember(confirmation.member)
    } else if (confirmation?.kind === "leave") {
      void leaveWorkspace(confirmation.workspaceName)
    }
  }

  // A failed background refetch keeps the data: stale beats nothing.
  const failed =
    (membersQuery.isError && !data) || (current.isError && !current.data)
  const found = data?.members.find((member) => member.id === panelMemberId)
  // Someone else may remove the person while their panel is open: the panel
  // keeps the last view, read-only, and closes so its exit still plays.
  const [lastPanelMember, setLastPanelMember] =
    useState<WorkspaceMember | null>(null)
  if (found && found !== lastPanelMember) setLastPanelMember(found)
  const panelMember = found ?? lastPanelMember
  if (panelOpen && data && panelMemberId && !found) setPanelOpen(false)
  const panelAccess = panelMember?.access ?? null
  const ownerLabel =
    data?.ownerLabel ?? current.data?.workspace.ownerLabel ?? ""
  const candidates = (data?.members ?? []).filter(
    (member) => !member.isOwner && !member.isMe
  )

  return (
    <LazyMotion features={domMax} strict>
      <PageContainer>
        <PageHeader
          title="Membros"
          description="Quem faz parte deste workspace, o que cada pessoa pode fazer e os convites que ainda esperam resposta."
          actions={
            canInvite ? (
              <Button className="max-md:h-11" onClick={() => setInviting(true)}>
                <IconUserPlus aria-hidden />
                Convidar
              </Button>
            ) : null
          }
        />

        {failed ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 border-t py-8"
          >
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">
                Não foi possível carregar os membros
              </p>
              <p className="text-sm text-muted-foreground">
                Verifique sua conexão e tente de novo.
              </p>
            </div>
            <Button
              variant="outline"
              className="max-md:h-11"
              onClick={() => {
                void membersQuery.refetch()
                void current.refetch()
              }}
            >
              Tentar de novo
            </Button>
          </div>
        ) : !data || !me || !current.data ? (
          <MembersSkeleton />
        ) : (
          <div
            className="flex animate-quiet-fade flex-col gap-10"
            onPointerOver={preloadMemberParts}
            onFocus={preloadMemberParts}
          >
            <MembersSection
              members={data.members}
              hidden={removed}
              ownerLabel={ownerLabel}
              listRef={listRef}
              registerButton={registerButton}
              onOpen={openPanel}
            />
            <div id="convites-pendentes" className="scroll-mt-24 empty:hidden">
              <InvitationsSection
                invitations={data.invitations}
                canResend={canInvite}
                canCancel={canCancelInvites}
              />
            </div>
          </div>
        )}
      </PageContainer>

      <Suspense fallback={null}>
        {panelMember && viewer && data ? (
          <LazyMemberAccessShell
            open={panelOpen}
            onOpenChange={setPanelOpen}
            onClosed={() => setPanelMemberId(null)}
            initialFocus={() => true}
            finalFocus={() =>
              rowButtons.current.get(panelMember.id) ?? listRef.current
            }
            title={`Acesso de ${panelMember.name}`}
            description="O que esta pessoa pode fazer no workspace."
          >
            <LazyMemberAccessPanel
              key={panelMember.id}
              member={panelMember}
              access={panelAccess ?? { permissions: {} }}
              ownerLabel={ownerLabel}
              viewer={viewer}
              canUpdate={canUpdateMembers && Boolean(found)}
              canDelete={canRemoveMembers && Boolean(found)}
              savedVersion={access.savedVersion(panelMember.id)}
              onChange={(next) => void access.update(panelMember.id, next)}
              onTransfer={(member) => {
                setPanelOpen(false)
                setTransferTo(member.id)
                setTransferOpen(true)
              }}
              onRemove={(member) => {
                setPanelOpen(false)
                ask({ kind: "remove", member }, member.id)
              }}
              onLeave={() => {
                setPanelOpen(false)
                ask(
                  {
                    kind: "leave",
                    workspaceName: current.data?.workspace.name ?? "",
                  },
                  panelMember.id
                )
              }}
            />
          </LazyMemberAccessShell>
        ) : null}

        {/* Not gated on being the owner: the transfer itself makes me stop
          being one, and the flow must still finish and close. */}
        {current.data && (partsMounted || transferTo !== null) ? (
          <LazyTransferFlow
            open={transferOpen}
            onOpenChange={setTransferOpen}
            workspaceName={current.data.workspace.name}
            ownerLabel={ownerLabel}
            members={candidates}
            initialMemberId={transferTo}
            finalFocus={() =>
              rowButtons.current.get(transferTo ?? "") ?? listRef.current
            }
          />
        ) : null}
      </Suspense>

      {canInvite ? (
        <InviteDialog
          open={inviting}
          onOpenChange={setInviting}
          canGiveFull={canGiveFull}
        />
      ) : null}
      <ConfirmDialog
        confirmation={confirmation}
        open={confirmOpen}
        pending={leave.isPending}
        finalFocus={focusTarget}
        onOpenChange={(open) => {
          if (!leave.isPending) setConfirmOpen(open)
        }}
        onConfirm={confirm}
      />
    </LazyMotion>
  )
}

function MembersSkeleton() {
  return (
    <div className="flex flex-col gap-10" aria-busy aria-label="Carregando">
      <SkeletonRows title="w-20" count={4} avatar="rounded-full" />
      <SkeletonRows title="w-36" count={2} avatar="rounded-full" />
    </div>
  )
}

function SkeletonRows({
  title,
  count,
  avatar,
}: {
  title: string
  count: number
  avatar: string
}) {
  return (
    <div className="flex flex-col gap-3">
      <Skeleton className={`h-4 ${title}`} />
      <div className="border-t">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex items-center gap-3 border-b py-3">
            <Skeleton className={`size-8 shrink-0 ${avatar}`} />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-48 max-w-full" />
            </div>
            <Skeleton className="hidden h-3 w-24 md:block" />
            <Skeleton className="h-6 w-20 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  )
}
