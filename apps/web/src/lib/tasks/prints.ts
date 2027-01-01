import type { QueryClient } from "@tanstack/react-query"

import { apiErrorMessage } from "@/lib/api"
import { putFile } from "@/lib/images/put-file"
import { queryKeys } from "@/lib/query-keys"
import { attachPrint, createPrintUploadUrl, fetchTask } from "@/lib/tasks/api"
import { settleTask } from "@/lib/tasks/cache"
import { refreshEventsHead } from "@/lib/tasks/refresh"
import { printTypeOf } from "@/lib/tasks/composer"
import { createStore, useStore } from "@/lib/tasks/store"
import { toast } from "@/lib/toast"

/**
 * Prints are sent after the task exists: the task shows at once, and its
 * detail shows each print's progress until it is stored. The store outlives
 * the screens, so leaving the task does not stop an upload.
 */
export type PrintUpload = {
  id: string
  taskId: string
  /** The local thumbnail, shown until the stored image replaces it. */
  url: string
  progress: number
  failed: boolean
}

const uploads = createStore<PrintUpload[]>([])
const NONE: PrintUpload[] = []

export function useTaskUploads(taskId: string | null): PrintUpload[] {
  const all = useStore(uploads)
  if (!taskId || all.length === 0) return NONE
  const mine = all.filter((upload) => upload.taskId === taskId)
  return mine.length > 0 ? mine : NONE
}

function update(id: string, patch: Partial<PrintUpload>) {
  uploads.set((all) =>
    all.map((upload) => (upload.id === id ? { ...upload, ...patch } : upload))
  )
}

function finish(upload: PrintUpload) {
  uploads.set((all) => all.filter((item) => item.id !== upload.id))
  URL.revokeObjectURL(upload.url)
}

async function sendOne(upload: PrintUpload, file: File, creation: boolean) {
  try {
    const contentType = printTypeOf(file)
    if (!contentType) throw new Error("Not a print")
    const { url, headers, key } = await createPrintUploadUrl(upload.taskId, {
      contentType,
      size: file.size,
    })
    await putFile(
      url,
      file,
      headers,
      (progress) => update(upload.id, { progress }),
      new AbortController().signal
    )
    await attachPrint(upload.taskId, key, creation)
    return true
  } catch (error) {
    update(upload.id, { failed: true })
    toast.error(
      apiErrorMessage(error, "Não foi possível enviar um print. Tente de novo.")
    )
    return false
  }
}

/**
 * Sends the prints of a just-created task, one after the other (a phone on a
 * slow network does not fight itself), then reads the detail again so the
 * stored images take the thumbnails' place. `creation` says these are the
 * prints of the task being made (the composer): the server may then count them
 * in its "created" entry. Anything else (prints added to an existing task)
 * leaves it off, so each one shows in the history.
 */
export async function uploadPrints(
  queryClient: QueryClient,
  workspaceId: string | null,
  taskId: string,
  files: readonly { file: File; url: string }[],
  { creation = false }: { creation?: boolean } = {}
) {
  const batch: PrintUpload[] = files.map(({ url }) => ({
    id: crypto.randomUUID(),
    taskId,
    url,
    progress: 0,
    failed: false,
  }))
  uploads.set((all) => [...all, ...batch])

  for (const [index, upload] of batch.entries()) {
    const file = files[index]?.file
    if (!file) continue
    // One print at a time, on purpose: a phone on a slow network does not fight itself.
    // oxlint-disable-next-line eslint/no-await-in-loop
    if (!(await sendOne(upload, file, creation))) continue
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop
      settleTask(queryClient, workspaceId, await fetchTask(taskId))
    } catch {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.taskDetail(workspaceId, taskId),
      })
    }
    // A folded print changes the "created" entry, and this tab ignores its own
    // realtime signal: read the top of the history again.
    // oxlint-disable-next-line eslint/no-await-in-loop
    if (creation) await refreshEventsHead(queryClient, workspaceId, taskId)
    finish(upload)
  }
}

/** A failed print leaves the grid when the person taps it. */
export function dismissUpload(upload: PrintUpload) {
  finish(upload)
}
