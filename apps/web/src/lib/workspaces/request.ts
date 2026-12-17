import {
  getBelievedWorkspaceId,
  WORKSPACE_HEADER,
} from "@/lib/workspaces/workspace-header"

/** The workspace of a request is no longer the one this tab believes in. */
class WorkspaceMismatchError extends Error {
  constructor() {
    super("WORKSPACE_MISMATCH")
    this.name = "WorkspaceMismatchError"
  }
}

/**
 * Options that pin a request to the workspace its query key (or mutation) was
 * made for, instead of whatever workspace is believed when the request is sent.
 * Throws when the two already differ, so a request for workspace A is never
 * cached under A after a switch to B.
 */
export function workspaceRequest(
  workspaceId: string | null,
  signal?: AbortSignal
) {
  if (workspaceId === null || getBelievedWorkspaceId() !== workspaceId) {
    throw new WorkspaceMismatchError()
  }
  return { headers: { [WORKSPACE_HEADER]: workspaceId }, init: { signal } }
}
