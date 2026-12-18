import {
  STATUS_LABEL,
  type TaskEvent,
  type TaskStatus,
} from "@/lib/tasks/shared"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** "agora", "há 12 min", "há 3 h", "ontem", "há 4 dias", then the date. */
export function relativeTime(iso: string, now = Date.now()): string {
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return ""
  const elapsed = Math.max(0, now - time)
  if (elapsed < MINUTE) return "agora"
  if (elapsed < HOUR) return `há ${Math.floor(elapsed / MINUTE)} min`
  if (elapsed < DAY) return `há ${Math.floor(elapsed / HOUR)} h`
  const days = Math.floor(elapsed / DAY)
  if (days === 1) return "ontem"
  if (days < 14) return `há ${days} dias`
  return new Date(time).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "short",
    year: days > 300 ? "numeric" : undefined,
  })
}

/** A key from a name: the first letters of its words, or its first letters. */
export function suggestProjectKey(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter(Boolean)
  const first = words[0]
  if (!first) return ""
  const key =
    words.length >= 2
      ? words.map((word) => word[0]).join("")
      : first.slice(0, 3)
  return key.slice(0, 5)
}

function isStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && Object.hasOwn(STATUS_LABEL, value)
}

const PREVIOUS_TITLE_CLIP = 80

/** "editou o título (era "…")": the old title stays readable, the rest is named. */
function describeEdit(event: TaskEvent): string {
  const fields = event.data?.fields ?? []
  const previousTitle = event.data?.previous?.title
  const parts: string[] = []
  if (fields.includes("title")) {
    const old =
      typeof previousTitle === "string"
        ? ` (era "${
            previousTitle.length > PREVIOUS_TITLE_CLIP
              ? `${previousTitle.slice(0, PREVIOUS_TITLE_CLIP)}…`
              : previousTitle
          }")`
        : ""
    parts.push(`o título${old}`)
  }
  if (fields.includes("description")) parts.push("a descrição")
  if (fields.includes("priority")) parts.push("a prioridade")
  if (parts.length === 0) return "editou a tarefa"
  return `editou ${parts.join(", ")}`
}

/**
 * What an entry of the history says, in pt-BR, after the actor's name. The
 * comment or note of an entry is shown apart (`event.body`).
 */
export function describeEvent(event: TaskEvent): string {
  switch (event.kind) {
    case "created": {
      const prints = event.data?.count ?? 0
      if (prints <= 0) return "criou a tarefa"
      return `criou a tarefa com ${prints} ${prints === 1 ? "print" : "prints"}`
    }
    case "edited":
      return describeEdit(event)
    case "status": {
      const to = event.data?.to
      if (event.data?.returned) return "devolveu a tarefa com um comentário"
      if (isStatus(to)) return `moveu para ${STATUS_LABEL[to]}`
      return "mudou o status"
    }
    case "comment":
      return "comentou"
    case "claimed":
      return "pegou a tarefa"
    case "progress":
      return "atualizou o progresso"
    case "released":
      return "liberou a tarefa"
    case "lease_expired":
      return "a trava expirou e a tarefa voltou para A fazer"
    case "pr_linked":
      return "vinculou um PR"
    case "image_added":
      return "adicionou um print"
    case "image_removed":
      return "removeu um print"
    default:
      // A kind only a newer server knows.
      return "fez uma alteração"
  }
}

const PR_URL =
  /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)\/?(?:[?#]\S*)?$/

/** The PR number of a GitHub pull request link, or null when it is not one. */
export function prNumber(url: string): string | null {
  return PR_URL.exec(url.trim())?.[1] ?? null
}

const LOOSE_PR =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)(?:[/?#]\S*)?$/i

/**
 * What a person pastes, as the canonical PR link the API accepts: the scheme
 * and "www." are optional and anything after the number (/files, ?diff=…)
 * is dropped. Null when it is not a GitHub pull request at all.
 */
export function normalizePrUrl(input: string): string | null {
  const match = LOOSE_PR.exec(input.trim())
  if (!match) return null
  const [, owner, repo, number] = match
  return `https://github.com/${owner}/${repo}/pull/${number}`
}
