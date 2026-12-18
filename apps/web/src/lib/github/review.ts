import {
  MERGE_METHOD_LABEL,
  type CheckState,
  type MergeMethod,
  type PrBlocker,
  type PrCheck,
  type PrStatus,
} from "api/github-shared"

/** What the review footer's main button does. */
export type ReviewAction = "approve" | "merge"

const ACTION_KEY = "tracker.review-action"

/** The part of `Storage` this file uses, so a test can hand in a plain object. */
type KeyValueStore = Pick<Storage, "getItem" | "setItem">

function isReviewAction(value: unknown): value is ReviewAction {
  return value === "approve" || value === "merge"
}

/** The last action this person chose; `merge` until they pick another. */
export function readReviewAction(
  store: KeyValueStore | undefined = browserStore()
): ReviewAction {
  try {
    const value = store?.getItem(ACTION_KEY)
    return isReviewAction(value) ? value : "merge"
  } catch {
    return "merge"
  }
}

export function storeReviewAction(
  action: ReviewAction,
  store: KeyValueStore | undefined = browserStore()
) {
  try {
    store?.setItem(ACTION_KEY, action)
  } catch {
    // Private window or blocked storage: the choice just lasts until reload.
  }
}

function browserStore(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// Blockers
// ---------------------------------------------------------------------------

/** The blockers about the pull request itself; the other two are about the person. */
export type PrBlockerOfPr = Exclude<
  PrBlocker,
  { code: "not_connected" } | { code: "no_permission" }
>

function isPrBlocker(blocker: PrBlocker): blocker is PrBlockerOfPr {
  return blocker.code !== "not_connected" && blocker.code !== "no_permission"
}

/** The blocker worth a button: the first one about the pull request. */
export function leadBlocker(
  blockers: readonly PrBlocker[]
): PrBlockerOfPr | null {
  return blockers.find(isPrBlocker) ?? null
}

/** "Checks rodando": the reason on the button, as short as it gets. */
export function blockerLabel(blocker: PrBlockerOfPr): string {
  switch (blocker.code) {
    case "checks_pending":
      return "Checks rodando"
    case "checks_failing":
      return blocker.failing.length === 1
        ? "1 check falhando"
        : `${blocker.failing.length} checks falhando`
    case "conflict":
      return `Conflito com ${blocker.base}`
    case "head_moved":
      return "PR mudou"
    default:
      return "Rascunho"
  }
}

const shortSha = (sha: string) => sha.slice(0, 7)

/** The one-sentence explanation: what is wrong and what to do about it. */
export function blockerText(blocker: PrBlockerOfPr): string {
  switch (blocker.code) {
    case "checks_pending":
      return blocker.pending === 1
        ? `1 de ${blocker.total} checks ainda está rodando. O merge libera quando terminar.`
        : `${blocker.pending} de ${blocker.total} checks ainda estão rodando. O merge libera quando terminarem.`
    case "checks_failing":
      return blocker.failing.length === 1
        ? `${blocker.failing[0]} falhou. Corrija no PR antes do merge.`
        : `${blocker.failing.join(", ")} falharam. Corrija no PR antes do merge.`
    case "conflict":
      return `O PR tem conflitos com ${blocker.base}. Resolva no PR antes do merge.`
    case "head_moved":
      return `O PR recebeu commits depois da revisão (${shortSha(blocker.reviewedSha)} → ${shortSha(blocker.headSha)}). Revise de novo antes do merge.`
    default:
      return "O PR ainda é um rascunho. Marque como pronto para revisão no GitHub."
  }
}

// ---------------------------------------------------------------------------
// What the footer offers
// ---------------------------------------------------------------------------

export type MergeAccess =
  /** Merge can go now (or opens the connect dialog when `connect`). */
  | { kind: "ready"; connect: boolean }
  /** The person may not merge here. */
  | { kind: "no_permission" }
  /** The pull request is not mergeable yet; `blocker` says why. */
  | { kind: "blocked"; blocker: PrBlockerOfPr }
  /** Nothing to merge: no app, no pull request, or it is already merged or closed. */
  | { kind: "unavailable" }

/** Whether the merge actions are open, and if not, why. */
export function mergeAccess(status: PrStatus | null): MergeAccess {
  if (!status || status.state === "merged" || status.state === "closed") {
    return { kind: "unavailable" }
  }
  if (status.blockers.some((blocker) => blocker.code === "no_permission")) {
    return { kind: "no_permission" }
  }
  const lead = leadBlocker(status.blockers)
  if (lead) return { kind: "blocked", blocker: lead }
  return {
    kind: "ready",
    connect: status.blockers.some(
      (blocker) => blocker.code === "not_connected"
    ),
  }
}

/** What a key press on the review footer asks for. */
export type ShortcutIntent = "approve" | "merge"

/** How long after a review action the shortcuts stay quiet (a second press is not a new decision). */
export const SHORTCUT_LOCK_MS = 800

export type ShortcutInput = {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  repeat: boolean
  defaultPrevented: boolean
  /** An IME is composing: Enter belongs to it. */
  composing: boolean
  /** The press happened where text is typed, or inside a dialog or menu. */
  editable: boolean
  returning: boolean
  /** An approve, complete or merge is still on its way. */
  busy: boolean
  /** Within {@link SHORTCUT_LOCK_MS} of the last review action. */
  locked: boolean
  status: "review" | "approved" | "other"
  mergeReady: boolean
}

/**
 * ⌘↵ approves, ⌘⇧↵ approves and merges (an approved task merges on either);
 * null when the press is not for the footer or must wait. Never anything
 * while an action is pending, so a repeated press cannot merge what a first
 * one only approved.
 */
export function shortcutIntent(input: ShortcutInput): ShortcutIntent | null {
  if (input.key !== "Enter" || !(input.metaKey || input.ctrlKey)) return null
  if (input.defaultPrevented || input.repeat || input.composing) return null
  if (input.editable || input.returning || input.busy || input.locked) {
    return null
  }
  if (input.status === "other") return null
  if (input.status === "approved" || input.shiftKey) {
    return input.mergeReady ? "merge" : null
  }
  return "approve"
}

export const NO_PERMISSION = "Você não tem permissão para fazer merge."
export const NO_METHOD = "O repositório não permite nenhum método de merge"

/** Why the merge actions are off, or null when they are open. */
export function mergeBlockReason(
  access: MergeAccess,
  method: MergeMethod | null
): string | null {
  if (access.kind === "blocked") return blockerText(access.blocker)
  if (access.kind === "no_permission") return NO_PERMISSION
  // The repository allows none of the three: there is no way to merge from here.
  if (method === null) return NO_METHOD
  return null
}

/** The merge method a merge would use: the person's pick when allowed, else the default. */
export function methodFor(
  status: Pick<PrStatus, "allowedMethods" | "defaultMethod">,
  picked: MergeMethod | null
): MergeMethod | null {
  if (picked && status.allowedMethods.includes(picked)) return picked
  return status.defaultMethod
}

export function methodLabel(method: MergeMethod): string {
  return MERGE_METHOD_LABEL[method]
}

/** The words on the main button. */
export function mainLabel(input: {
  approved: boolean
  action: ReviewAction
}): string {
  if (input.approved) return "Fazer merge e concluir"
  return input.action === "merge" ? "Aprovar e fazer merge" : "Aprovar"
}

// ---------------------------------------------------------------------------
// The chip and the hover card
// ---------------------------------------------------------------------------

/** "48 s", "1 min 12 s": how long a check took; "" while it runs. */
export function formatDuration(ms: number | null): string {
  if (ms === null) return ""
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
}

/** What the right side of a check line says. */
export function checkDetail(check: PrCheck): string {
  if (check.state === "pending") return "rodando"
  if (check.state === "skipped") return "pulado"
  return formatDuration(check.durationMs)
}

export type CheckTone = "pass" | "run" | "fail" | "idle"

export function checkTone(state: CheckState): CheckTone {
  switch (state) {
    case "success":
      return "pass"
    case "pending":
      return "run"
    case "failure":
      return "fail"
    default:
      return "idle"
  }
}
