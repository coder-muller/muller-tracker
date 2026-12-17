import {
  TASK_IMAGE_MAX_BYTES,
  TASK_IMAGES_MAX,
  type TaskPriority,
} from "@/lib/tasks/shared"
import { createStore, useStore } from "@/lib/tasks/store"

/** A print waiting to be sent once the task exists. */
type DraftPrint = {
  id: string
  file: File
  /** An object URL for the thumbnail (freed when the print leaves the draft). */
  url: string
}

export type Draft = {
  title: string
  description: string
  /** Null until a project is chosen (the one on screen, or the first). */
  projectId: string | null
  priority: TaskPriority
  prints: DraftPrint[]
}

const EMPTY: Draft = {
  title: "",
  description: "",
  projectId: null,
  priority: "none",
  prints: [],
}

/** The draft outlives the dialog: closing never loses what was typed. */
const draftStore = createStore<Draft>(EMPTY)
const openStore = createStore<boolean>(false)

export const useDraft = () => useStore(draftStore)
export const useComposerOpen = () => useStore(openStore)

export const getDraft = () => draftStore.get()

/**
 * Opens the dialog. `projectId` is the project on screen: a draft that is
 * still empty follows it, one with something typed keeps its own.
 */
export function openComposer(projectId?: string | null) {
  const draft = draftStore.get()
  if (projectId && (draft.projectId === null || !isDirty(draft))) {
    editDraft({ projectId })
  }
  openStore.set(true)
}

export function closeComposer() {
  openStore.set(false)
}

export function editDraft(patch: Partial<Draft>) {
  draftStore.set((draft) => ({ ...draft, ...patch }))
}

/** A draft is worth keeping once there is anything in it. */
export function isDirty(draft: Draft) {
  return Boolean(
    draft.title.trim() || draft.description.trim() || draft.prints.length > 0
  )
}

export const PRINT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const
export type PrintType = (typeof PRINT_TYPES)[number]

/** The print type of a file, or null when it is not one we accept. */
export function printTypeOf(file: File): PrintType | null {
  return PRINT_TYPES.find((type) => type === file.type) ?? null
}

/** Why a file cannot be a print, or null when it can. */
function printProblem(file: File): string | null {
  if (printTypeOf(file) === null) {
    return "Envie prints em PNG, JPG ou WebP."
  }
  if (file.size > TASK_IMAGE_MAX_BYTES) return "Cada print pode ter até 10 MB."
  return null
}

/** Adds the files that can be prints; returns the first problem, if any. */
export function addPrints(files: Iterable<File>): string | null {
  let problem: string | null = null
  const added: DraftPrint[] = []
  const room = TASK_IMAGES_MAX - draftStore.get().prints.length
  for (const file of files) {
    if (!file.type.startsWith("image/")) continue
    const found = printProblem(file)
    if (found) {
      problem ??= found
      continue
    }
    if (added.length >= room) {
      problem ??= `No máximo ${TASK_IMAGES_MAX} prints por tarefa.`
      break
    }
    added.push({
      id: crypto.randomUUID(),
      file,
      url: URL.createObjectURL(file),
    })
  }
  if (added.length > 0) {
    draftStore.set((draft) => ({
      ...draft,
      prints: [...draft.prints, ...added],
    }))
  }
  return problem
}

export function removePrint(id: string) {
  const removed = draftStore.get().prints.find((print) => print.id === id)
  if (removed) URL.revokeObjectURL(removed.url)
  draftStore.set((draft) => ({
    ...draft,
    prints: draft.prints.filter((print) => print.id !== id),
  }))
}

/** Empties the draft (keeping the project) and frees the thumbnails. */
export function discardDraft() {
  const { projectId, prints } = draftStore.get()
  for (const print of prints) URL.revokeObjectURL(print.url)
  draftStore.set({ ...EMPTY, projectId })
}

/**
 * Takes the draft out for sending: the form is empty at once (the dialog
 * closes), and a failed send gives it back with `restoreDraft`. The
 * thumbnails stay alive, they belong to whoever holds the draft now.
 */
export function takeDraft(): Draft {
  const draft = draftStore.get()
  draftStore.set({ ...EMPTY, projectId: draft.projectId })
  return draft
}

export function restoreDraft(draft: Draft) {
  draftStore.set(draft)
}
