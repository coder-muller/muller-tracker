/**
 * Shared by the API and the web (`api/tasks-shared`): the vocabulary, the
 * status flow, the key and PR rules, and the wire shapes of projects, tasks
 * and their history. The server enforces these rules and the client mirrors
 * them, so this file must never import anything server-only.
 */
import {
  defaultMarkFor,
  isMarkPalette,
  type MarkPalette,
  type WorkspaceMark,
} from "../workspaces/shared"

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/** The flow: todo -> doing -> review -> approved -> done. */
export const TASK_STATUSES = [
  "todo",
  "doing",
  "review",
  "approved",
  "done",
] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "A fazer",
  doing: "Em andamento",
  review: "Para revisar",
  approved: "Aprovado",
  done: "Concluído",
}

/**
 * How lists order their sections: what waits on a person comes first
 * (review, then approved), then the work in flight, then what is waiting to
 * be picked up, and finished work last.
 */
export const STATUS_ORDER: readonly TaskStatus[] = [
  "review",
  "approved",
  "doing",
  "todo",
  "done",
]

export const STATUS_RANK: Record<TaskStatus, number> = {
  review: 0,
  approved: 1,
  doing: 2,
  todo: 3,
  done: 4,
}

/** What a list shows when no `status` is given: the work still open. */
export const DEFAULT_STATUS_FILTER: readonly TaskStatus[] = [
  "review",
  "doing",
  "todo",
]

export function isTaskStatus(value: unknown): value is TaskStatus {
  return TASK_STATUSES.some((status) => status === value)
}

/** Sorts statuses the way lists section them. */
export function compareStatus(a: TaskStatus, b: TaskStatus) {
  return STATUS_RANK[a] - STATUS_RANK[b]
}

/** Devolver: a person sends reviewed work back to "A fazer", with a comment. */
export function canReturn(status: TaskStatus) {
  return status === "review" || status === "approved"
}

/** Aprovar: only work waiting for review. */
export function canApprove(status: TaskStatus) {
  return status === "review"
}

/** Concluir: only approved work (after the PR was merged). */
export function canComplete(status: TaskStatus) {
  return status === "approved"
}

// ---------------------------------------------------------------------------
// Priority
// ---------------------------------------------------------------------------

export const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const
export type Priority = (typeof PRIORITIES)[number]

export const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: "Urgente",
  high: "Alta",
  medium: "Média",
  low: "Baixa",
  none: "Sem prioridade",
}

export function isPriority(value: unknown): value is Priority {
  return PRIORITIES.some((priority) => priority === value)
}

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

export const TITLE_MAX = 200
/** A title is one line: no control characters, so it cannot fake a section of what agents read. */
// oxlint-disable-next-line no-control-regex -- matching control characters is the point
export const TITLE_SINGLE_LINE = /^[^\u0000-\u001f\u007f\u0085\u2028\u2029]*$/
export const TITLE_SINGLE_LINE_MESSAGE =
  "The title must be a single line, without line breaks or control characters"
export const DESCRIPTION_MAX = 20_000
export const EVENT_BODY_MAX = 20_000
export const PROJECT_NAME_MAX = 80
export const PROJECT_KEY_MIN = 2
export const PROJECT_KEY_MAX = 5

/** Prints on a task: png, jpg or webp, up to 10 MB each, a handful per task. */
export const TASK_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export const TASK_IMAGES_MAX = 20

/** What an agent sends with a review request (a delivery). */
export const DELIVERY_IMAGES_MAX = 6
export const DELIVERY_CAPTION_MAX = 200
/** Verification lines: how many, and how long each is. */
export const DELIVERY_ITEMS_MAX = 20
export const DELIVERY_ITEM_MAX = 300
export const DELIVERY_NOTES_MAX = 10_000

export const TASK_LIST_DEFAULT_LIMIT = 200
export const TASK_LIST_MAX_LIMIT = 500
/** History pages: the first one is 50 entries, the next ones 20. */
export const EVENTS_FIRST_PAGE = 50
export const EVENTS_NEXT_PAGE = 20

// ---------------------------------------------------------------------------
// Lease
// ---------------------------------------------------------------------------

/** A claim is a lease: it lasts this long without a signal. */
export const LEASE_MINUTES = 30
export const LEASE_MS = LEASE_MINUTES * 60 * 1000
/** What agents are told: signal at least this often while working. */
export const HEARTBEAT_EVERY_MINUTES = 10

// ---------------------------------------------------------------------------
// Project keys and task codes
// ---------------------------------------------------------------------------

const KEY_PATTERN = new RegExp(`^[A-Z]{${PROJECT_KEY_MIN},${PROJECT_KEY_MAX}}$`)

/** The same rule as a Postgres regex (the table's check constraint). */
export const PROJECT_KEY_SQL_PATTERN = `^[A-Z]{${PROJECT_KEY_MIN},${PROJECT_KEY_MAX}}$`

export function isProjectKey(value: unknown): value is string {
  return typeof value === "string" && KEY_PATTERN.test(value)
}

/** What a person typed as a key, cleaned up: letters only, upper case, at most 5. */
export function normalizeProjectKey(input: string): string {
  return stripAccents(input)
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, PROJECT_KEY_MAX)
}

export function taskCode(key: string, number: number) {
  return `${key}-${number}`
}

const CODE_PATTERN = new RegExp(
  `^([A-Za-z]{${PROJECT_KEY_MIN},${PROJECT_KEY_MAX}})-([1-9][0-9]{0,8})$`
)

/** `CAL-14` (any case) as its key and number; null for anything else. */
export function parseTaskCode(
  input: string
): { key: string; number: number } | null {
  const match = CODE_PATTERN.exec(input.trim())
  if (!match) return null
  const [, key = "", number = ""] = match
  return { key: key.toUpperCase(), number: Number(number) }
}

function stripAccents(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "")
}

const STOP_WORDS = new Set([
  "a",
  "o",
  "as",
  "os",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "the",
  "of",
  "and",
  "app",
])

/**
 * Suggests a key for a project name: an acronym the name starts with
 * ("CGM Service" -> CGM), otherwise the start of its last meaningful word
 * ("Müller Calendar" -> CAL, "Müller Core" -> CORE), since the first word is
 * often the brand every project shares. Candidates in `taken` are skipped
 * (the longer start of the word, the initials, then letters of the name),
 * so the suggestion is free whenever one can be found. An empty string when
 * the name has no letters.
 */
export function suggestProjectKey(
  name: string,
  taken: Iterable<string> = []
): string {
  const used = new Set([...taken].map((key) => key.toUpperCase()))
  const words = stripAccents(name)
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
  const meaningful = words.filter((word) => !STOP_WORDS.has(word.toLowerCase()))
  const pool = meaningful.length > 0 ? meaningful : words
  if (pool.length === 0) return ""

  const first = pool[0] ?? ""
  const last = pool.at(-1) ?? ""
  const shortOf = (word: string, length = 3) =>
    word.length <= PROJECT_KEY_MAX && word.length >= PROJECT_KEY_MIN
      ? word.toUpperCase()
      : word.slice(0, length).toUpperCase()

  const candidates: string[] = []
  const acronym =
    first.length >= PROJECT_KEY_MIN &&
    first.length <= PROJECT_KEY_MAX &&
    first === first.toUpperCase()
  if (acronym) candidates.push(first.toUpperCase())
  candidates.push(shortOf(last))
  for (const length of [4, 5])
    candidates.push(last.slice(0, length).toUpperCase())
  candidates.push(
    pool
      .map((word) => word[0] ?? "")
      .join("")
      .slice(0, PROJECT_KEY_MAX)
      .toUpperCase()
  )
  const letters = pool.join("").toUpperCase()
  for (let start = 0; start + 3 <= letters.length; start++) {
    candidates.push(letters.slice(start, start + 3))
  }

  const valid = candidates.filter(isProjectKey)
  return valid.find((key) => !used.has(key)) ?? valid[0] ?? ""
}

// ---------------------------------------------------------------------------
// Pull request URLs
// ---------------------------------------------------------------------------

/** The same rule as a Postgres regex (the table's check constraint). */
export const PR_URL_SQL_PATTERN =
  "^https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[1-9][0-9]*$"

const PR_URL_PATTERN =
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9][0-9]*$/

/** `.` and `..` match the character class but name no owner or repository. */
function hasDotSegment(owner: string | undefined, repo: string | undefined) {
  return [owner, repo].some((part) => part === "." || part === "..")
}

/** Whether the value is exactly a canonical pull request URL. */
export function isPrUrl(value: unknown): value is string {
  if (typeof value !== "string" || !PR_URL_PATTERN.test(value)) return false
  const [, , , owner, repo] = value.split("/")
  return !hasDotSegment(owner, repo)
}

/**
 * The canonical pull request URL of whatever a person pasted (a trailing
 * slash, `/files`, `/commits`, a query or a `#comment` anchor are dropped),
 * or null when it is not an https github.com pull request.
 */
export function normalizePrUrl(input: string): string | null {
  const trimmed = input.trim()
  if (trimmed.length === 0 || trimmed.length > 300) return null
  const match =
    /^(https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9][0-9]*)(?:\/[A-Za-z0-9_./-]*)?\/?(?:[?#].*)?$/.exec(
      trimmed
    )
  const canonical = match?.[1]
  return canonical && isPrUrl(canonical) ? canonical : null
}

/** `owner/repo#12` for showing a pull request URL; null when it is not one. */
export function prLabel(url: string): string | null {
  const match =
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/([0-9]+)$/.exec(url)
  return match ? `${match[1]}/${match[2]}#${match[3]}` : null
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export const EVENT_ACTOR_TYPES = ["user", "agent", "system"] as const
export type EventActorType = (typeof EVENT_ACTOR_TYPES)[number]

export const EVENT_KINDS = [
  "created",
  "edited",
  "status",
  "comment",
  "claimed",
  "progress",
  "released",
  "lease_expired",
  "pr_linked",
  "image_added",
  "image_removed",
] as const
export type EventKind = (typeof EVENT_KINDS)[number]

/**
 * What an event keeps besides its text: `from`/`to` for a status change
 * (`returned` when a person sent it back with a comment), `fields` for an
 * edit, `url` for a linked pull request, `holder` for an expired lease.
 */
export type TaskEventData = {
  from?: TaskStatus
  to?: TaskStatus
  returned?: boolean
  fields?: string[]
  /** What an edit replaced: only the title and description that changed. */
  previous?: { title?: string; description?: string }
  url?: string
  holder?: string
  previousHolder?: string
  count?: number
}

// ---------------------------------------------------------------------------
// Agents: keys, appearance, client
// ---------------------------------------------------------------------------

/** Every key starts with this, so a leaked one is easy to recognise and revoke. */
export const AGENT_KEY_PREFIX = "mtk_"
export const AGENT_KEY_NAME_MIN = 2
export const AGENT_KEY_NAME_MAX = 60
/** Keys per person per workspace: far past honest use. */
export const AGENT_KEYS_MAX = 20
/** Calls one key may make per window. */
export const AGENT_KEY_RATE_MAX = 120
export const AGENT_KEY_RATE_WINDOW_MS = 60_000

/** The pictures an agent can wear; "initials" draws the name's first letters. */
export const AGENT_ICONS = [
  "initials",
  "robot",
  "sparkles",
  "terminal",
  "code",
  "cpu",
  "bolt",
  "brain",
] as const
export type AgentIcon = (typeof AGENT_ICONS)[number]

/** How an agent looks wherever it acts: a palette (the workspace marks') and an icon. */
export type AgentAvatar = { palette: MarkPalette; icon: AgentIcon }

export function isAgentIcon(value: unknown): value is AgentIcon {
  return AGENT_ICONS.some((icon) => icon === value)
}

export function isAgentAvatar(value: unknown): value is AgentAvatar {
  if (!value || typeof value !== "object") return false
  return (
    isMarkPalette(Reflect.get(value, "palette")) &&
    isAgentIcon(Reflect.get(value, "icon"))
  )
}

/** What a key wears until its person picks something: a palette from its name. */
export function defaultAgentAvatar(name: string): AgentAvatar {
  return { palette: defaultMarkFor(name).palette, icon: "initials" }
}

/**
 * The program an agent connects with, as it introduced itself on `initialize`
 * (`claude-code 2.1.0`, `codex-cli 0.4`, `cursor`). The model is not part of
 * the protocol, so it is never guessed.
 */
export type AgentClient = { name: string; version: string | null }

export const CLIENT_NAME_MAX = 80

/**
 * The `clientInfo` an MCP client sends on `initialize`, cleaned up: control
 * characters dropped, lengths capped. Null when it names nothing.
 */
/** A client's text without control characters, trimmed and capped. */
function cleanClientText(input: unknown) {
  if (typeof input !== "string") return ""
  let kept = ""
  for (const char of input) {
    const code = char.codePointAt(0) ?? 0
    if (code >= 32 && code !== 127) kept += char
  }
  return kept.trim().slice(0, CLIENT_NAME_MAX)
}

export function parseClientInfo(value: unknown): AgentClient | null {
  if (!value || typeof value !== "object") return null
  const name = cleanClientText(Reflect.get(value, "name"))
  if (name.length === 0) return null
  const version = cleanClientText(Reflect.get(value, "version"))
  return { name, version: version.length > 0 ? version : null }
}

/** "claude-code 2.1.0": how a client reads in a line. */
export function clientLabel(client: AgentClient) {
  return client.version ? `${client.name} ${client.version}` : client.name
}

export type WireAgentKey = {
  id: string
  /** The agent's display name ("Claude Code no Mac"). */
  name: string
  avatar: AgentAvatar
  /** The first characters, to recognise the key in a list. */
  start: string | null
  createdAt: string
  /** The last call made with the key; null if it was never used. */
  lastUsedAt: string | null
  /** The program that last introduced itself with this key; null until one does. */
  lastClient: (AgentClient & { seenAt: string }) | null
  /** Whether the person looking made it (only theirs can be changed by them). */
  mine: boolean
  /** Who made it. */
  ownerName: string
}

export type CreatedAgentKey = WireAgentKey & {
  /** The whole key: shown once, never stored in the clear. */
  key: string
}

// ---------------------------------------------------------------------------
// Wire shapes
// ---------------------------------------------------------------------------

export type ProjectCounts = Record<TaskStatus, number>

export type WireProject = {
  id: string
  key: string
  name: string
  mark: WorkspaceMark
  /** `/api/images/...` path of the uploaded logo, or null for the drawn mark. */
  logo: string | null
  createdAt: string
  archivedAt: string | null
  /** Tasks per status (the rail shows what is open). */
  counts: ProjectCounts
}

/** A list row: only what the list draws. */
export type TaskRow = {
  id: string
  projectId: string
  number: number
  title: string
  status: TaskStatus
  priority: Priority
  imageCount: number
  prUrl: string | null
  /** An agent holds the claim and its lease has not expired. */
  working: boolean
  claimedByName: string | null
  /** How the agent holding the claim looks; null when nobody does. */
  claimedByAvatar: AgentAvatar | null
  updatedAt: string
}

export type TaskListPage = {
  items: TaskRow[]
  nextCursor: string | null
  /** Tasks per status for the same project scope; only on the first page. */
  counts?: ProjectCounts
}

export type WireTaskEvent = {
  id: string
  kind: EventKind
  actorType: EventActorType
  actorName: string
  /** An agent's look and program as they were then; null for people and the system. */
  actorAvatar: AgentAvatar | null
  actorClient: AgentClient | null
  body: string | null
  data: TaskEventData | null
  createdAt: string
}

export type TaskEventsPage = {
  items: WireTaskEvent[]
  nextCursor: string | null
}

export type TaskImage = {
  id: string
  /** Short-lived signed GET URL. */
  url: string
  width: number
  height: number
}

export type TaskClaim = {
  name: string
  avatar: AgentAvatar | null
  client: AgentClient | null
  leaseExpiresAt: string | null
  lastSignalAt: string | null
}

/** One screenshot of a delivery, with the caption saying what it shows. */
export type DeliveryImage = {
  id: string
  /** Short-lived signed GET URL. */
  url: string
  width: number
  height: number
  caption: string
}

/** What an agent handed in when it asked for review. */
export type WireDelivery = {
  id: string
  /** 1 for the first request for review, 2 after a return, and so on. */
  round: number
  agentName: string
  agentAvatar: AgentAvatar | null
  agentClient: AgentClient | null
  createdAt: string
  /** What changed, in Markdown. */
  summary: string
  verified: string[]
  notVerified: string[]
  /** Markdown, or null. */
  notes: string | null
  images: DeliveryImage[]
}

/** An earlier round: only that it happened and how the person answered it. */
export type EarlierDelivery = {
  id: string
  round: number
  agentName: string
  createdAt: string
  /** The person's return comment, when the task came back after this round. */
  returnComment: string | null
  returnedAt: string | null
}

export type TaskDetail = TaskRow & {
  /** `CAL-14`. */
  code: string
  projectKey: string
  description: string
  images: TaskImage[]
  claim: TaskClaim | null
  createdBy: { name: string; agent: boolean; avatar: AgentAvatar | null }
  createdAt: string
  statusChangedAt: string
  eventCount: number
  latestEvent: WireTaskEvent | null
  /** The newest delivery (null when the task was never sent for review). */
  delivery: WireDelivery | null
  /** The rounds before it, oldest first. */
  earlierDeliveries: EarlierDelivery[]
}
