import {
  canApprove,
  canComplete,
  canReturn,
  STATUS_LABEL,
  type TaskStatus,
} from "./shared"

/** Who asks for a status change: a person in the app, or an agent over MCP. */
export type TransitionBy = "person" | "agent"

/**
 * What an agent may do to a task's status, and nothing else:
 * claim (todo -> doing), submit for review (doing -> review), release
 * (doing -> todo) and complete (approved -> done). Approving and returning
 * work are decisions people make.
 */
const AGENT_MOVES: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  todo: ["doing"],
  doing: ["review", "todo"],
  review: [],
  approved: ["done"],
  done: [],
}

/**
 * Whether the move is allowed. A person may set any status by hand (from the
 * status menu); the dedicated actions (approve, return, complete) are checked
 * by their own rule.
 */
export function canMove(
  from: TaskStatus,
  to: TaskStatus,
  by: TransitionBy
): boolean {
  if (from === to) return false
  if (by === "person") return true
  return AGENT_MOVES[from].includes(to)
}

export type DedicatedAction = "approve" | "return" | "complete"

/** The rule of Aprovar, Devolver and Concluir. */
export function canDo(action: DedicatedAction, from: TaskStatus): boolean {
  if (action === "approve") return canApprove(from)
  if (action === "return") return canReturn(from)
  return canComplete(from)
}

/** What a person is told when an action does not fit the task's status. */
export function whyNot(action: DedicatedAction, from: TaskStatus): string {
  const now = `The task is "${STATUS_LABEL[from]}"`
  if (action === "approve") {
    return `${now}: only a task "Para revisar" can be approved`
  }
  if (action === "return") {
    return `${now}: only a task "Para revisar" or "Aprovado" can be returned`
  }
  return `${now}: only an approved task can be completed`
}
