import {
  isAuditAction,
  type AuditAction,
  type AuditChange,
  type AuditDetails,
  type AuditDomain,
  type AuditRisk,
  type WireAuditEntry,
} from "api/audit-shared"
import { PERMISSION_CATALOG } from "api/workspaces-shared"

import { markLabel } from "@/components/workspaces/workspace-mark"
import { dayLabel, formatTime, toDateKey } from "@/lib/dates"
import { formatCount } from "@/lib/format"
import { prNumber } from "@/lib/tasks/format"
import { PRIORITY_LABEL, STATUS_LABEL } from "@/lib/tasks/shared"

/**
 * pt-BR copy for the audit log, pure so it can be tested. A row reads as one
 * sentence ("Ana excluiu o evento Reunião semanal"), a second quiet line, and,
 * opened, the before → after of what changed. `now` is always passed in.
 */

export const RISK_LABELS: Record<AuditRisk, string> = {
  low: "Baixo",
  medium: "Médio",
  high: "Alto",
}

export const DOMAIN_LABELS: Record<AuditDomain, string> = {
  workspace: "Workspace",
  member: "Membros",
  invitation: "Convites",
  project: "Projetos",
  task: "Tarefas",
  agent: "Agentes",
}

// ---------------------------------------------------------------------------
// The sentence
// ---------------------------------------------------------------------------

/** What the person did, without them. A new action in the API fails the type. */
const VERBS = {
  "workspace.create": "criou o workspace",
  "workspace.update": "editou o workspace",
  "workspace.transfer": "transferiu a posse do workspace para",
  "member.join": "entrou no workspace",
  "member.leave": "saiu do workspace",
  "member.update": "mudou o cargo de",
  "member.access": "alterou o acesso de",
  "member.projects": "alterou os projetos visíveis para",
  "member.remove": "removeu",
  "invitation.create": "convidou",
  "invitation.resend": "reenviou o convite para",
  "invitation.cancel": "cancelou o convite de",
  "invitation.reject": "recusou o convite",
  "project.create": "criou o projeto",
  "project.update": "editou o projeto",
  "project.archive": "arquivou o projeto",
  "task.create": "criou a tarefa",
  "task.update": "editou a tarefa",
  "task.move": "moveu a tarefa",
  "task.claim": "pegou a tarefa",
  "task.release": "liberou a tarefa",
  "task.expire": "devolveu por inatividade a tarefa",
  "task.submit": "enviou para revisão a tarefa",
  "task.approve": "aprovou a tarefa",
  "task.return": "devolveu a tarefa",
  "task.complete": "concluiu a tarefa",
  "task.merge": "fez merge do PR e concluiu a tarefa",
  "task.pr": "vinculou um PR à tarefa",
  "task.review_head": "revisou as mudanças novas do PR da tarefa",
  "task.image_add": "adicionou um print à tarefa",
  "task.image_remove": "removeu um print da tarefa",
  "task.delivery_image_add": "adicionou prints à entrega da tarefa",
  "task.delete": "apagou a tarefa",
  "agent.create": "criou a chave do agente",
  "agent.update": "editou o agente",
  "agent.revoke": "revogou a chave do agente",
} as const satisfies Record<AuditAction, string>

/** Actions whose target is already the actor's own (so the sentence skips it). */
const OWN_TARGET: ReadonlySet<string> = new Set(["invitation.reject"])

/** "Você" for the signed-in user, the name for anyone else. */
function actorName(
  actor: WireAuditEntry["actor"],
  viewerId: string | null
): string {
  if (!actor) return "Alguém"
  if (actor.id !== null && actor.id === viewerId) return "Você"
  return actor.name.trim() === "" ? "Alguém" : actor.name
}

export type AuditSentence = {
  actor: string
  verb: string
  target: string | null
}

/**
 * The three parts of a row's sentence. An action this build does not know
 * still reads, with a neutral verb (its raw code is on the second line).
 */
export function describeAudit(
  entry: Pick<WireAuditEntry, "action" | "actor" | "target">,
  viewerId: string | null
): AuditSentence {
  return {
    actor: actorName(entry.actor, viewerId),
    verb: isAuditAction(entry.action)
      ? VERBS[entry.action]
      : "fez uma alteração",
    target:
      OWN_TARGET.has(entry.action) || !entry.target?.label.trim()
        ? null
        : entry.target.label,
  }
}

/** The sentence as plain text, for a tooltip. */
export function sentenceText({ actor, verb, target }: AuditSentence): string {
  return target ? `${actor} ${verb} ${target}` : `${actor} ${verb}`
}

// ---------------------------------------------------------------------------
// The quiet line
// ---------------------------------------------------------------------------

/** "12.345", or null for a count that cannot be one (NaN, negative). */
function validCount(count: number): string | null {
  return Number.isFinite(count) && count >= 0 ? formatCount(count) : null
}

type AuditMeta = {
  count: string | null
}

/** What the second line adds to the code: the count, when the entry has one. */
function describeMeta(entry: Pick<WireAuditEntry, "details">): AuditMeta {
  const { count } = entry.details
  return { count: count === undefined ? null : validCount(count) }
}

// ---------------------------------------------------------------------------
// Days and instants
// ---------------------------------------------------------------------------

export type AuditDay = {
  /** "YYYY-MM-DD" of the local day. */
  key: string
  /** "Hoje", "Ontem", else "qui., 3 de dez." (the year only when not this one). */
  label: string
  entries: WireAuditEntry[]
}

/** Newest-first entries split by local day, in the same order. */
export function groupAuditByDay(
  entries: readonly WireAuditEntry[],
  now: Date
): AuditDay[] {
  const days: AuditDay[] = []
  for (const entry of entries) {
    const at = new Date(entry.at)
    const key = toDateKey(at)
    const last = days.at(-1)
    if (last?.key === key) last.entries.push(entry)
    else days.push({ key, label: dayLabel(at, now), entries: [entry] })
  }
  return days
}

const fullDate = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
})

/** "sábado, 5 de dezembro de 2026, 14:32:08": the full date, to the second. */
export function formatStamp(at: Date): string {
  const seconds = String(at.getSeconds()).padStart(2, "0")
  return `${fullDate.format(at)}, ${formatTime(at)}:${seconds}`
}

// ---------------------------------------------------------------------------
// What changed
// ---------------------------------------------------------------------------

export type ChangeView =
  /** A value that became another: the old one is struck, the new one is ink. */
  | { kind: "swap"; label: string; from: string; to: string }
  /** Things added and removed from a set. */
  | { kind: "list"; label: string; added: string[]; removed: string[] }
  /** A change with no before and after to show. */
  | { kind: "note"; label: string; text: string }

const NONE = "Nenhum"

const PERMISSION_LABELS: ReadonlyMap<string, string> = new Map(
  PERMISSION_CATALOG.flatMap((entry) =>
    entry.actions.map(
      ({ action, label }) => [`${entry.resource}.${action}`, label] as const
    )
  )
)

const PRESETS: Record<string, string> = {
  basic: "Básico",
  full: "Acesso total",
  custom: "Personalizado",
}

function viewsOf(change: AuditChange): ChangeView[] {
  switch (change.field) {
    case "name":
      return [swap("Nome", change.from, change.to)]
    case "label":
      // The owner's position today; a role's name in older entries, so the
      // label names neither.
      return [swap("Nome exibido", change.from, change.to)]
    case "email":
      return [swap("E-mail", change.from, change.to)]
    case "logo":
      return [
        {
          kind: "note",
          label: "Logo",
          text: !change.to
            ? "Removido"
            : change.from
              ? "Trocado"
              : "Adicionado",
        },
      ]
    case "mark":
      return [swap("Marca", markLabel(change.from), markLabel(change.to))]
    case "title":
      return [swap("Título", change.from, change.to)]
    case "priority":
      return [
        swap(
          "Prioridade",
          codeLabel(PRIORITY_LABEL, change.from),
          codeLabel(PRIORITY_LABEL, change.to)
        ),
      ]
    case "status":
      return [
        swap(
          "Status",
          codeLabel(STATUS_LABEL, change.from),
          codeLabel(STATUS_LABEL, change.to)
        ),
      ]
    case "pr":
      return [swap("PR", prText(change.from), prText(change.to), "Nenhum")]
    case "description":
      return [{ kind: "note", label: "Descrição", text: "Alterada" }]
    case "permissions":
      return [
        {
          kind: "list",
          label: "Permissões",
          added: change.added.map((key) => PERMISSION_LABELS.get(key) ?? key),
          removed: change.removed.map(
            (key) => PERMISSION_LABELS.get(key) ?? key
          ),
        },
      ]
    default:
      // A field only a newer server knows: nothing to draw, nothing to break.
      return []
  }
}

/** A status or priority code as its pt-BR label (an unknown code as it is). */
function codeLabel(
  labels: Record<string, string>,
  code: string | null
): string | null {
  return code === null ? null : (labels[code] ?? code)
}

/** "#12" for a GitHub pull request link, the link itself otherwise. */
function prText(url: string | null): string | null {
  if (!url) return null
  const number = prNumber(url)
  return number ? `#${number}` : url
}

function swap(
  label: string,
  from: string | null,
  to: string | null,
  none: string = NONE
): ChangeView {
  return { kind: "swap", label, from: from ?? none, to: to ?? none }
}

/** Every change of an entry as a line to draw, in the order the server sent. */
export function describeChanges(details: AuditDetails): ChangeView[] {
  return (details.changes ?? []).flatMap((change) => {
    try {
      return viewsOf(change)
    } catch {
      // A change shaped by a newer server must not take the page down.
      return []
    }
  })
}

// ---------------------------------------------------------------------------
// The facts under the changes
// ---------------------------------------------------------------------------

export type AuditFact = { label: string; value: string }

/** What the entry says besides its changes (not the code, the time or the risk). */
export function describeFacts(
  entry: Pick<WireAuditEntry, "action" | "target" | "details">
): AuditFact[] {
  const { details } = entry
  const facts: AuditFact[] = []

  if (entry.action === "invitation.reject" && entry.target) {
    facts.push({ label: "E-mail", value: entry.target.label })
  }
  if (details.email && details.email !== entry.target?.label) {
    facts.push({ label: "E-mail", value: details.email })
  }
  if (details.accessPreset) {
    facts.push({
      label: "Acesso",
      value: PRESETS[details.accessPreset] ?? details.accessPreset,
    })
  }
  if (details.note === "left") {
    facts.push({ label: "Depois", value: "Saiu do workspace" })
  } else if (details.note) {
    // A project's note is its key, a task's its code.
    const label = entry.action.startsWith("project.")
      ? "Sigla"
      : entry.action.startsWith("task.")
        ? "Código"
        : "Nota"
    facts.push({ label, value: details.note })
  }
  const count = describeMeta(entry).count
  if (count) facts.push({ label: "Quantidade", value: count })
  return facts
}

/**
 * Who and what, in full: the row's sentence truncates a long name and a phone
 * has no tooltip, so the opened row spells both out.
 */
export function describeParties(
  entry: Pick<WireAuditEntry, "action" | "actor" | "target">
): AuditFact[] {
  const name = entry.actor?.name.trim()
  // An agent or the system is not a person: the label says which it is.
  const who = entry.actor?.agent
    ? "Agente"
    : entry.actor && entry.actor.id === null && name
      ? "Sistema"
      : name
        ? "Pessoa"
        : "Quem"
  const parties: AuditFact[] = [
    { label: who, value: name || "Não identificada" },
  ]
  if (!OWN_TARGET.has(entry.action) && entry.target?.label.trim()) {
    parties.push({ label: "Alvo", value: entry.target.label })
  }
  return parties
}
