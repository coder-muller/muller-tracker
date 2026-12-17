/**
 * The workspace this tab believes is active. The `_authed` guard sets it from the
 * session it just read; every `/api/workspaces/*` call sends it as `x-workspace-id`,
 * so the server can refuse (409 `WORKSPACE_CHANGED`) when another tab or device
 * switched workspaces and this screen would show data from the wrong one.
 */
export const WORKSPACE_HEADER = "x-workspace-id"

let believedWorkspaceId: string | null = null

export function setBelievedWorkspaceId(workspaceId: string | null) {
  believedWorkspaceId = workspaceId
}

export function getBelievedWorkspaceId() {
  return believedWorkspaceId
}

type Listener = () => void

let onWorkspaceChanged: Listener | null = null

/** Installed once by the signed-in layout; it refreshes workspaces. */
export function setWorkspaceChangedHandler(listener: Listener | null) {
  onWorkspaceChanged = listener
}

export function notifyWorkspaceChanged() {
  onWorkspaceChanged?.()
}
