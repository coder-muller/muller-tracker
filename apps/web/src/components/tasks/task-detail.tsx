import { memo, useEffect, useMemo, useRef, useState } from "react"
import { useRouterState } from "@tanstack/react-router"
import {
  IconChecks,
  IconChevronRight,
  IconFileUnknown,
  IconGitPullRequest,
  IconHistory,
  IconPencil,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"

import { AgentAvatar } from "@/components/agents/agent-avatar"
import { LogoMark } from "@/components/logo"
import { ProjectLogo } from "@/components/projects/project-logo"
import { PANE_HEADER, PROP_CHIP } from "@/components/tasks/glyphs"
import { Markdown } from "@/components/tasks/markdown"
import { PrChip } from "@/components/tasks/pr-chip"
import { PriorityMenu, StatusMenu } from "@/components/tasks/property-menus"
import { ReviewFooter } from "@/components/tasks/review-footer"
import { CodeMenu, copyText } from "@/components/tasks/task-menus"
import { TaskDelivery } from "@/components/tasks/task-delivery"
import { TaskImages } from "@/components/tasks/task-images"
import { TitleEditor } from "@/components/tasks/title-editor"
import { EmptyState } from "@/components/workspaces/empty-state"
import { apiErrorMessage } from "@/lib/api"
import { clientName, holdLines } from "@/lib/agents/avatar"
import { describeEvent, relativeTime } from "@/lib/tasks/format"
import { isHandoff, takeHandoff } from "@/lib/tasks/handoff"
import { markSeen, useSeenEvent } from "@/lib/tasks/local"
import { useUpdateTask } from "@/lib/tasks/mutations"
import { dismissUpload, useTaskUploads } from "@/lib/tasks/prints"
import { useTaskDetail, useTaskRows } from "@/lib/tasks/queries"
import {
  DESCRIPTION_MAX,
  taskCode,
  type Project,
  type TaskRow,
} from "@/lib/tasks/shared"

type Props = {
  row: TaskRow
  project: Project | undefined
  statusOpen: boolean
  onStatusOpenChange: (open: boolean) => void
  historyOpen: boolean
  onToggleHistory: () => void
  /** Phone: the way back to the list. */
  onBack?: () => void
  backLabel?: string
}

/**
 * True once a delivery shows up that was not there when this task was first
 * read on this screen: the agent just handed it in (or handed in again), and
 * the card arrives once. A task opened with its delivery already there never
 * animates it.
 */
function useDeliveryArrived(
  taskId: string,
  loaded: boolean,
  deliveryId: string | null
) {
  const [baseline, setBaseline] = useState<{
    taskId: string
    deliveryId: string | null
  } | null>(null)
  if (loaded && baseline?.taskId !== taskId) {
    setBaseline({ taskId, deliveryId })
  }
  return (
    deliveryId !== null &&
    baseline?.taskId === taskId &&
    baseline.deliveryId !== deliveryId
  )
}

/** The task's place while it loads: the same blocks, so nothing jumps. */
function BodySkeleton() {
  return (
    <div className="flex flex-col gap-2.5" aria-hidden>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-[92%]" />
      <Skeleton className="h-4 w-[68%]" />
    </div>
  )
}

function Description({
  taskId,
  description,
  disabled,
}: {
  taskId: string
  description: string
  disabled: boolean
}) {
  const update = useUpdateTask()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(description)

  if (editing) {
    return (
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setEditing(false)
          if (value.trim() !== description.trim()) {
            update.mutate({ id: taskId, patch: { description: value.trim() } })
          }
        }}
      >
        <Textarea
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just chose to edit it
          autoFocus
          value={value}
          maxLength={DESCRIPTION_MAX}
          aria-label="Descrição"
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            } else if (event.key === "Escape") {
              event.stopPropagation()
              setEditing(false)
            }
          }}
          className="field-sizing-content min-h-32 resize-none text-base leading-[1.65] md:text-[15px]"
        />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setEditing(false)}
          >
            Cancelar
          </Button>
          <Button type="submit" size="sm">
            Salvar
          </Button>
        </div>
      </form>
    )
  }

  return (
    <div className="group/desc relative">
      {description ? (
        <Markdown
          source={description}
          className="text-[15px] leading-[1.65] text-foreground/90"
        />
      ) : (
        <p className="text-[15px] text-muted-foreground">Sem descrição.</p>
      )}
      {disabled ? null : (
        <button
          type="button"
          onClick={() => {
            setValue(description)
            setEditing(true)
          }}
          aria-label="Editar a descrição"
          className="absolute -top-1 -right-2 grid size-8 place-items-center rounded-lg text-muted-foreground opacity-0 transition-[opacity,background-color] duration-150 group-hover/desc:opacity-100 hover:bg-muted focus-visible:opacity-100 max-md:opacity-100"
        >
          <IconPencil className="size-4" />
        </button>
      )}
    </div>
  )
}

/**
 * The task beside the list. Title, status, priority and PR change in place
 * (and at once: the list changes with them); the footer holds what the person
 * decides after the agent is done. The compact row is enough to paint the
 * header, so J/K never shows an empty pane while the rest loads.
 */
export const TaskDetail = memo(function TaskDetail({
  row,
  project,
  statusOpen,
  onStatusOpenChange,
  historyOpen,
  onToggleHistory,
  onBack,
  backLabel,
}: Props) {
  const detail = useTaskDetail(row.id.startsWith("tmp-") ? null : row.id)
  const data = detail.data
  const update = useUpdateTask()
  const uploads = useTaskUploads(row.id)
  const pending = row.id.startsWith("tmp-")

  // The first look is the baseline: only what arrives after it is "new".
  const seen = useSeenEvent(row.id)
  const latest = data?.latestEvent ?? null
  useEffect(() => {
    if (latest && seen === undefined) markSeen(row.id, latest.id)
  }, [row.id, latest, seen])
  const unseen = latest !== null && seen !== undefined && latest.id > seen

  const delivery = data?.delivery ?? null
  const deliveryArrived = useDeliveryArrived(
    row.id,
    data !== undefined,
    delivery?.id ?? null
  )

  const agentName = row.claimedByName ?? data?.claim?.name ?? "Agente"
  const claimClient = clientName(data?.claim?.client)

  const save = (patch: Parameters<typeof update.mutate>[0]["patch"]) =>
    update.mutate({ id: row.id, patch })

  // Arriving from a review (not from J/K or a click in the list): the content
  // eases in once and the focus lands on the title. A new task replaces the
  // old one at once, so pressing Aprovar again never waits on a transition.
  const arrived = useMemo(() => isHandoff(row.id), [row.id])
  const titleRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (takeHandoff(row.id)) titleRef.current?.focus({ preventScroll: true })
  }, [row.id])

  return (
    <article className="flex h-full min-h-0 flex-col">
      <header
        className={cn(
          PANE_HEADER,
          "@container gap-2 pr-2 pl-3 md:pr-3 md:pl-6"
        )}
      >
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="-ml-1 flex h-9 min-w-0 items-center gap-1 rounded-lg pr-2 pl-1 text-sm text-muted-foreground active:bg-muted"
          >
            <IconChevronRight className="size-4 shrink-0 rotate-180" />
            <span className="truncate">{backLabel}</span>
          </button>
        ) : (
          <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
            {project ? (
              <ProjectLogo
                project={project}
                className="size-4 shrink-0 rounded-[4px]"
              />
            ) : null}
            <span className="min-w-0 truncate">{project?.name}</span>
            <IconChevronRight className="size-3.5 shrink-0 text-muted-foreground/50" />
            {project && row.number > 0 ? (
              <CodeMenu
                row={row}
                code={taskCode(project.key, row.number)}
                projectKey={project.key}
                trigger={
                  <button
                    type="button"
                    onClick={() => {
                      const code = taskCode(project.key, row.number)
                      void copyText(
                        code,
                        <span>
                          <span className="font-mono text-xs">{code}</span>{" "}
                          copiado
                        </span>
                      )
                    }}
                    className="-mx-1.5 shrink-0 rounded-md px-1.5 py-0.5 font-mono text-xs whitespace-nowrap outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-muted data-[popup-open]:text-foreground"
                  >
                    {taskCode(project.key, row.number)}
                  </button>
                }
              />
            ) : (
              <span className="shrink-0 font-mono text-xs">…</span>
            )}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {latest ? (
            <span className="flex max-w-56 min-w-0 items-center gap-1.5 text-xs text-muted-foreground/80 @max-[520px]:hidden">
              {latest.actorType === "agent" ? (
                <AgentAvatar
                  name={latest.actorName}
                  avatar={latest.actorAvatar}
                  size={16}
                />
              ) : null}
              <span className="truncate">
                {latest.actorType === "system" ? "" : `${latest.actorName} `}
                {describeEvent(latest)} · {relativeTime(latest.createdAt)}
              </span>
            </span>
          ) : null}
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={onToggleHistory}
                  aria-pressed={historyOpen}
                  aria-label={
                    unseen && !historyOpen
                      ? "Histórico, com novidades"
                      : "Histórico"
                  }
                  className="relative grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-[background-color,color] duration-150 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:text-foreground max-md:size-11"
                >
                  <IconHistory className="size-[18px]" stroke={1.75} />
                  {unseen && !historyOpen ? (
                    <span className="absolute top-2 right-2 size-2 rounded-full bg-foreground ring-2 ring-background" />
                  ) : null}
                </button>
              }
            />
            <TooltipContent side="bottom">Histórico · H</TooltipContent>
          </Tooltip>
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          key={row.id}
          className={cn(
            "mx-auto flex max-w-[720px] flex-col gap-6 px-4 pt-6 pb-12 md:px-8 md:pt-8",
            arrived &&
              "animate-[rise_160ms_var(--ease-out-strong)_backwards] [--rise:6px]"
          )}
        >
          <div className="flex flex-col gap-3">
            <TitleEditor
              key={row.id}
              buttonRef={titleRef}
              title={row.title}
              disabled={pending}
              onSave={(title) => save({ title })}
            />
            <div className="-ml-2 flex flex-wrap items-center gap-0.5">
              <StatusMenu
                status={row.status}
                open={statusOpen}
                onOpenChange={onStatusOpenChange}
                disabled={pending}
                onChange={(status) => save({ status })}
              />
              <PriorityMenu
                priority={row.priority}
                disabled={pending}
                onChange={(priority) => save({ priority })}
              />
              {row.working || data?.claim ? (
                <span className={PROP_CHIP}>
                  <AgentAvatar
                    name={agentName}
                    avatar={row.claimedByAvatar ?? data?.claim?.avatar}
                    size={18}
                    working={row.working}
                    focusable={row.working}
                    label={
                      row.working
                        ? holdLines({
                            name: agentName,
                            claimedAt: data?.claim?.claimedAt ?? row.claimedAt,
                            lastSignalAt:
                              data?.claim?.lastSignalAt ?? row.lastSignalAt,
                          })
                        : undefined
                    }
                  />
                  <span>
                    {row.working
                      ? `Trabalhando agora · ${agentName}`
                      : agentName}
                  </span>
                  {claimClient ? (
                    <span className="text-muted-foreground/70 max-md:hidden">
                      via {claimClient}
                    </span>
                  ) : null}
                </span>
              ) : null}
              <PrChip
                key={row.id}
                url={row.prUrl}
                disabled={pending}
                onSave={(prUrl) => save({ prUrl })}
              />
            </div>
          </div>

          {delivery ? (
            <TaskDelivery
              key={delivery.id}
              delivery={delivery}
              earlier={data?.earlierDeliveries ?? []}
              // The task's own status comes with the delivery, so a card that
              // arrives live is born open instead of opening after the list catches up.
              status={data?.status ?? row.status}
              arrive={deliveryArrived}
            />
          ) : null}

          {detail.isError && !data ? (
            <div className="flex items-center gap-3 text-[15px] text-muted-foreground">
              <span>
                {apiErrorMessage(
                  detail.error,
                  "Não foi possível abrir a tarefa."
                )}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void detail.refetch()}
              >
                Tentar de novo
              </Button>
            </div>
          ) : data ? (
            <Description
              key={row.id}
              taskId={row.id}
              description={data.description}
              disabled={pending}
            />
          ) : (
            <BodySkeleton />
          )}

          {data && !row.prUrl && !pending ? (
            // A touch screen has no way to paste outside a field.
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground pointer-coarse:hidden">
              <IconGitPullRequest className="size-3.5 shrink-0" />
              Cole um link de PR em qualquer lugar da tarefa: ele é vinculado na
              hora.
            </p>
          ) : null}

          <TaskImages
            images={data?.images ?? []}
            uploads={uploads}
            onDismissUpload={dismissUpload}
          />
        </div>
      </div>

      <ReviewFooter task={row} />
    </article>
  )
})

/**
 * The detail's place while no task is chosen: a hint to pick one, only the
 * quiet mark when the list has nothing to pick (`quiet`), or a way back when
 * the task in the link is gone (`missing`).
 */
export function NoTaskSelected({
  missing = false,
  quiet = false,
  onBack,
}: {
  missing?: boolean
  quiet?: boolean
  onBack?: () => void
}) {
  // Right after the last review of a project (and only while none is left):
  // say so, instead of asking for a task that has nothing to show.
  const finished = useRouterState({
    select: (state) => state.location.state.reviewDone,
  })
  const rows = useTaskRows().data
  const reviewed =
    !missing &&
    finished !== undefined &&
    !rows?.some((row) => row.projectId === finished && row.status === "review")
  const doneRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reviewed) doneRef.current?.focus({ preventScroll: true })
  }, [reviewed])

  if (reviewed) {
    return (
      <div className="flex h-full flex-col">
        <div className={PANE_HEADER} />
        <div className="grid flex-1 place-items-center p-8">
          <div
            ref={doneRef}
            tabIndex={-1}
            className="w-full max-w-sm animate-[rise_160ms_var(--ease-out-strong)_backwards] outline-none [--rise:6px]"
          >
            <EmptyState
              icon={IconChecks}
              title="Nada mais para revisar"
              description="Você revisou tudo neste projeto."
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className={PANE_HEADER} />
      {missing ? (
        <EmptyState
          variant="plain"
          icon={IconFileUnknown}
          title="Não encontramos esta tarefa"
          description="O link pode estar errado, ou a tarefa foi removida."
          action={
            onBack ? (
              <Button variant="outline" size="sm" onClick={onBack}>
                Voltar às tarefas
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid flex-1 place-items-center p-8 text-center text-sm text-muted-foreground">
          <div className="flex flex-col items-center gap-3">
            <LogoMark className="size-7 text-muted-foreground/25" />
            {quiet ? null : <p>Escolha uma tarefa para ver os detalhes.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
