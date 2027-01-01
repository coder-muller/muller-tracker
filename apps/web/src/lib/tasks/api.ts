import { api, unwrap } from "@/lib/api"
import { uploadImage, type UploadOptions } from "@/lib/images/upload-image"
import type {
  Project,
  TaskDetail,
  TaskEvent,
  TaskEventsPage,
  TaskPriority,
  TaskRow,
  TaskStatus,
} from "@/lib/tasks/shared"
import type { Mark } from "@/components/workspaces/workspace-mark"
import type { PrintType } from "@/lib/tasks/composer"

/**
 * Every call the task screens make, in one place: the rest of the app sees
 * plain functions and the types of `shared.ts`.
 */

const projects = api.api.workspaces.projects
const tasks = api.api.workspaces.tasks

/** The most rows one list asks for (the API's cap). */
const ROWS_LIMIT = 500

export async function fetchProjects(): Promise<Project[]> {
  const result = await unwrap(projects.$get())
  return result.projects
}

export async function fetchTaskRows(): Promise<TaskRow[]> {
  const page = await unwrap(
    tasks.$get({ query: { project: "all", limit: ROWS_LIMIT } })
  )
  return page.items
}

export async function fetchTask(id: string): Promise<TaskDetail> {
  const result = await unwrap(tasks[":id"].$get({ param: { id } }))
  return result.task
}

export function fetchEvents(
  id: string,
  cursor: string | undefined,
  limit: number
): Promise<TaskEventsPage> {
  return unwrap(
    tasks[":id"].events.$get({
      param: { id },
      query: { limit, ...(cursor ? { cursor } : {}) },
    })
  )
}

export type TaskPatch = {
  title?: string
  description?: string
  priority?: TaskPriority
  status?: TaskStatus
  /** A pasted GitHub PR link, or null to clear it. */
  prUrl?: string | null
}

export async function patchTask(
  id: string,
  json: TaskPatch
): Promise<TaskDetail> {
  const result = await unwrap(tasks[":id"].$patch({ param: { id }, json }))
  return result.task
}

export async function createTask(json: {
  projectId: string
  title: string
  description?: string
  priority?: TaskPriority
}): Promise<{ task: TaskRow; code: string }> {
  return unwrap(tasks.$post({ json }))
}

export async function approveTask(id: string): Promise<TaskDetail> {
  const result = await unwrap(tasks[":id"].approve.$post({ param: { id } }))
  return result.task
}

export async function returnTask(
  id: string,
  comment: string
): Promise<TaskDetail> {
  const result = await unwrap(
    tasks[":id"].return.$post({ param: { id }, json: { comment } })
  )
  return result.task
}

export async function completeTask(id: string): Promise<TaskDetail> {
  const result = await unwrap(tasks[":id"].complete.$post({ param: { id } }))
  return result.task
}

export async function postComment(
  id: string,
  body: string
): Promise<TaskEvent | null> {
  const result = await unwrap(
    tasks[":id"].comments.$post({ param: { id }, json: { body } })
  )
  return result.event
}

export function createPrintUploadUrl(
  id: string,
  body: { contentType: PrintType; size: number }
): Promise<{ url: string; headers: Record<string, string>; key: string }> {
  return unwrap(
    tasks[":id"].images.uploads.$post({ param: { id }, json: body })
  )
}

/** `creation`: the print was sent along with creating the task (one history entry, not two). */
export function attachPrint(id: string, key: string, creation = false) {
  return unwrap(
    tasks[":id"].images.$put({
      param: { id },
      json: creation ? { key, creation } : { key },
    })
  )
}

export async function createProject(json: {
  name: string
  key: string
  mark: Mark
}): Promise<Project> {
  const result = await unwrap(projects.$post({ json }))
  return result.project
}

export async function patchProject(
  id: string,
  json: { name?: string; mark?: Mark }
): Promise<Project> {
  const result = await unwrap(projects[":id"].$patch({ param: { id }, json }))
  return result.project
}

export function archiveProject(id: string) {
  return unwrap(projects[":id"].$delete({ param: { id } }))
}

/** A picture chosen while creating a project, sent once the project exists. */
export function uploadProjectLogo(
  projectId: string,
  blob: Blob,
  options: UploadOptions
) {
  const logo = projects[":id"].logo
  const param = { id: projectId }
  return uploadImage(
    blob,
    {
      createUrl: (json) => unwrap(logo.uploads.$post({ param, json })),
      finalize: async (key) => {
        const result = await unwrap(logo.$put({ param, json: { key } }))
        return { image: result.logo, previousKey: result.previousKey }
      },
    },
    options
  )
}

export async function removeProjectLogo(projectId: string) {
  await unwrap(projects[":id"].logo.$delete({ param: { id: projectId } }))
}
