import { useState, type FormEvent } from "react"
import { IconExternalLink, IconGitPullRequest } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Textarea } from "@workspace/ui/components/textarea"

import { prNumber } from "@/lib/tasks/format"
import {
  useApproveTask,
  useCompleteTask,
  useReturnTask,
} from "@/lib/tasks/mutations"
import type { TaskRow } from "@/lib/tasks/shared"

/**
 * What the person decides once the agent is done. In "Para revisar": send it
 * back (a comment is required: it is what the next agent reads) or approve.
 * Once approved: open the PR, merge it on GitHub, then mark it done.
 */
export function ReviewFooter({ task }: { task: TaskRow }) {
  const approve = useApproveTask()
  const complete = useCompleteTask()
  const giveBack = useReturnTask()
  const [returning, setReturning] = useState(false)
  const [comment, setComment] = useState("")

  if (task.status === "approved") {
    const number = task.prUrl ? prNumber(task.prUrl) : null
    return (
      <footer className="flex shrink-0 items-center gap-2 border-t bg-background px-3 py-2.5 pb-[max(env(safe-area-inset-bottom),10px)] md:px-6">
        {task.prUrl ? (
          <a
            href={task.prUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="mr-auto flex h-11 min-w-0 items-center gap-1.5 rounded-md px-1 text-[13px] text-muted-foreground hover:text-foreground sm:h-9"
          >
            <IconGitPullRequest className="size-4 shrink-0" />
            <span className="truncate">
              {number ? `PR #${number}` : "Abrir o PR"}
            </span>
            <IconExternalLink className="size-3 shrink-0 opacity-60" />
          </a>
        ) : (
          <span className="mr-auto text-[13px] text-muted-foreground max-sm:hidden">
            Aprovada. Faça o merge e conclua.
          </span>
        )}
        <Button
          className="max-sm:h-11"
          onClick={() => complete.mutate({ id: task.id })}
        >
          Marcar como concluída
        </Button>
      </footer>
    )
  }

  if (task.status !== "review") return null

  function submit(event: FormEvent) {
    event.preventDefault()
    const text = comment.trim()
    if (!text) return
    giveBack.mutate({ id: task.id, comment: text })
    setComment("")
    setReturning(false)
  }

  return (
    <footer className="flex shrink-0 flex-col gap-2.5 border-t bg-background px-3 py-2.5 pb-[max(env(safe-area-inset-bottom),10px)] md:px-6">
      {returning ? (
        <form onSubmit={submit} className="flex flex-col gap-2.5">
          <label htmlFor="return-comment" className="text-[13px] font-medium">
            O que precisa mudar?
          </label>
          <Textarea
            id="return-comment"
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just chose to send it back
            autoFocus
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
              if (event.key === "Escape") {
                event.stopPropagation()
                setReturning(false)
              }
            }}
            placeholder="O próximo agente lê este comentário antes de recomeçar."
            enterKeyHint="send"
            rows={3}
            className="min-h-20 resize-none text-base md:text-[13px]"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              className="max-sm:h-11"
              onClick={() => setReturning(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={!comment.trim()}
              className="max-sm:h-11"
            >
              Devolver com o comentário
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-center gap-2">
          <span className="mr-auto text-[13px] text-muted-foreground max-sm:hidden">
            O agente terminou. Revise e decida.
          </span>
          <Button
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            onClick={() => setReturning(true)}
          >
            Devolver
          </Button>
          <Button
            className="max-sm:h-11 max-sm:flex-1"
            onClick={() => approve.mutate({ id: task.id })}
          >
            Aprovar
          </Button>
        </div>
      )}
    </footer>
  )
}
