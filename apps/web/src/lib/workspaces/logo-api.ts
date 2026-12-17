import { api, unwrap } from "@/lib/api"
import type { UndoTarget } from "@/lib/images/undo"
import {
  uploadImage,
  type ImageChange,
  type UploadOptions,
} from "@/lib/images/upload-image"
import { WORKSPACE_HEADER } from "@/lib/workspaces/workspace-header"

const logo = api.api.workspaces.logo

/**
 * A call that names its workspace keeps it (see `fetchWithWorkspace`): a workspace that
 * was just created is not the one the tab believes in yet.
 */
function inWorkspace(workspaceId: string | undefined) {
  return workspaceId
    ? { headers: { [WORKSPACE_HEADER]: workspaceId } }
    : undefined
}

/** Uploads a cropped logo and makes it the logo of the (active) workspace. */
export function uploadLogo(
  blob: Blob,
  options: UploadOptions & { workspaceId?: string }
) {
  const workspace = inWorkspace(options.workspaceId)
  return uploadImage(
    blob,
    {
      createUrl: (json) =>
        unwrap(logo["upload-url"].$post({ json }, workspace)),
      finalize: async (key) => {
        const result = await unwrap(
          logo.$put({ json: { source: "upload", key } }, workspace)
        )
        return { image: result.logo, previousKey: result.previousKey }
      },
    },
    options
  )
}

/** Each call below names its workspace: the active one may change before it ends. */
export async function drawLogo(
  seed: string,
  workspaceId?: string
): Promise<ImageChange> {
  const result = await unwrap(
    logo.$put({ json: { source: "dice", seed } }, inWorkspace(workspaceId))
  )
  return { image: result.logo, previousKey: result.previousKey }
}

export async function removeLogo(workspaceId?: string): Promise<ImageChange> {
  const result = await unwrap(logo.$delete(undefined, inWorkspace(workspaceId)))
  return { image: result.logo, previousKey: result.previousKey }
}

/** Puts back what a change replaced (see `resolveUndo`). */
export async function restoreLogo(
  target: UndoTarget,
  workspaceId?: string
): Promise<ImageChange> {
  if (target.type === "upload") {
    const result = await unwrap(
      logo.$put(
        { json: { source: "upload", key: target.key } },
        inWorkspace(workspaceId)
      )
    )
    return { image: result.logo, previousKey: result.previousKey }
  }
  if (target.type === "dice") return drawLogo(target.seed, workspaceId)
  if (target.type === "remove") return removeLogo(workspaceId)
  throw new Error("There is nothing to restore")
}

/**
 * The picture chosen while creating a workspace: sent once the workspace exists.
 * Never throws; `false` means the workspace keeps its drawn logo.
 */
export async function uploadFirstLogo(blob: Blob, workspaceId: string) {
  try {
    await uploadLogo(blob, {
      workspaceId,
      onProgress: () => undefined,
      signal: new AbortController().signal,
    })
    return true
  } catch {
    return false
  }
}
