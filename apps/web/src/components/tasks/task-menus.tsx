import type { ReactElement, ReactNode } from "react"
import {
  IconCopy,
  IconExternalLink,
  IconGitBranch,
  IconGitPullRequest,
  IconLink,
} from "@tabler/icons-react"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@workspace/ui/components/context-menu"

import { PriorityIcon, StatusIcon } from "@/components/tasks/glyphs"
import {
  isPriority,
  isStatus,
  STATUS_MENU,
} from "@/components/tasks/property-menus"
import { branchOf, taskUrl } from "@/lib/tasks/links"
import { useUpdateTask } from "@/lib/tasks/mutations"
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  TASK_PRIORITIES,
  type TaskRow,
} from "@/lib/tasks/shared"
import { toast } from "@/lib/toast"

/** Puts text on the clipboard and says so; says why when it cannot. */
export async function copyText(text: string, done: ReactNode) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
  } catch {
    toast.error("Não foi possível copiar. Tente de novo.")
  }
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs">{children}</span>
}

/** What a task can hand over: its code, its address and its branch name. */
function CopyItems({
  code,
  link,
  branch,
}: {
  code: string
  link: string
  branch: string
}) {
  return (
    <>
      <ContextMenuItem
        onClick={() =>
          void copyText(
            code,
            <span>
              <Mono>{code}</Mono> copiado
            </span>
          )
        }
      >
        <IconCopy />
        Copiar código
        <ContextMenuShortcut>{code}</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        onClick={() => void copyText(link, "Link da tarefa copiado")}
      >
        <IconLink />
        Copiar link
      </ContextMenuItem>
      <ContextMenuItem
        onClick={() =>
          void copyText(
            branch,
            <span>
              Branch copiada: <Mono>{branch}</Mono>
            </span>
          )
        }
      >
        <IconGitBranch />
        Copiar nome da branch
      </ContextMenuItem>
    </>
  )
}

type Subject = {
  row: TaskRow
  /** "TRA-5". */
  code: string
  projectKey: string
}

function copiesOf({ row, code, projectKey }: Subject) {
  return {
    code,
    link: taskUrl(window.location.origin, projectKey, row.number),
    branch: branchOf(projectKey, row.number, row.title),
  }
}

/**
 * Status and priority go through the same write the property chips use, so
 * the history, the list and realtime see one kind of change.
 */
function RowItems(subject: Subject) {
  const { row } = subject
  const update = useUpdateTask()
  return (
    <>
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <StatusIcon status={row.status} />
          Status
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-52">
          <ContextMenuRadioGroup
            value={row.status}
            onValueChange={(value) => {
              if (isStatus(value) && value !== row.status) {
                update.mutate({ id: row.id, patch: { status: value } })
              }
            }}
          >
            {STATUS_MENU.map((status) => (
              <ContextMenuRadioItem key={status} value={status}>
                <StatusIcon status={status} />
                {STATUS_LABEL[status]}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <PriorityIcon priority={row.priority} />
          Prioridade
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="w-48">
          <ContextMenuRadioGroup
            value={row.priority}
            onValueChange={(value) => {
              if (isPriority(value) && value !== row.priority) {
                update.mutate({ id: row.id, patch: { priority: value } })
              }
            }}
          >
            {TASK_PRIORITIES.map((priority) => (
              <ContextMenuRadioItem key={priority} value={priority}>
                <PriorityIcon priority={priority} />
                {PRIORITY_LABEL[priority]}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSeparator />
      <CopyItems {...copiesOf(subject)} />
      <ContextMenuItem
        onClick={() =>
          window.open(
            taskUrl(window.location.origin, subject.projectKey, row.number),
            "_blank",
            "noopener,noreferrer"
          )
        }
      >
        <IconExternalLink />
        Abrir em nova aba
      </ContextMenuItem>
      {row.prUrl ? (
        <ContextMenuItem
          onClick={() =>
            window.open(row.prUrl ?? "", "_blank", "noopener,noreferrer")
          }
        >
          <IconGitPullRequest />
          Abrir PR
        </ContextMenuItem>
      ) : null}
    </>
  )
}

/**
 * A row of the list with its menu: right click, the context-menu key or
 * Shift+F10, a 500ms press on touch. The menu's items mount only while it is
 * open, so a long list pays nothing for it. `trigger` is the row itself; the
 * menu puts `data-popup-open` on it while open.
 */
export function RowMenu({
  trigger,
  disabled,
  ...subject
}: Subject & { trigger: ReactElement; disabled?: boolean }) {
  return (
    <ContextMenu disabled={disabled}>
      <ContextMenuTrigger render={trigger} />
      <ContextMenuContent>
        <RowItems {...subject} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The task's code in the detail header: copy the code, the link, the branch. */
export function CodeMenu({
  trigger,
  ...subject
}: Subject & { trigger: ReactElement }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger render={trigger} />
      <ContextMenuContent>
        <CopyItems {...copiesOf(subject)} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
