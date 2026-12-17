import { useMutation, useQueryClient } from "@tanstack/react-query"

import { api, unwrap, unwrapAuth } from "@/lib/api"
import { authClient } from "@/lib/auth/lazy-client"
import { queryKeys } from "@/lib/query-keys"
import type { ImageOps } from "@/lib/images/image-ops"
import type { ImageChange } from "@/lib/images/upload-image"
import {
  removeLogo,
  restoreLogo,
  uploadFirstLogo,
  uploadLogo,
} from "@/lib/workspaces/logo-api"
import { useRefreshWorkspaces } from "@/lib/workspaces/refresh"
import { getBelievedWorkspaceId } from "@/lib/workspaces/workspace-header"
import type { ConfirmationProof } from "@/lib/workspaces/types"
import type { Mark } from "@/components/workspaces/workspace-mark"

/** Eight random base-36 characters, to keep two workspaces' slugs apart. */
function randomSuffix() {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join("")
}

/**
 * better-auth requires a slug; the server only fills it in when absent, so we
 * send a readable, unique one and the user never sees it.
 */
export function makeSlug(name: string) {
  const base = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)

  // Not `crypto.randomUUID()`: it is undefined on plain http (insecure contexts).
  return `${base || "workspace"}-${randomSuffix()}`
}

/**
 * Makes `nextWorkspaceId` the active workspace, or none. The server already moved
 * the session when it could; this makes the result certain.
 */
async function activate(nextWorkspaceId: string | null) {
  await unwrapAuth(
    authClient.organization.setActive({ organizationId: nextWorkspaceId })
  )
}

/**
 * Creates a workspace; it becomes the active one at once. The workspace is born with
 * its drawn `mark`; a picture the person picked (`logoBlob`) is sent right
 * after, and if that fails the workspace simply keeps the mark (`logoSent`
 * says so, the caller tells the person).
 */
export function useCreateWorkspace() {
  const refresh = useRefreshWorkspaces()

  return useMutation({
    mutationFn: async (input: {
      name: string
      mark: Mark
      logoBlob?: Blob | null
    }) => {
      const workspace = await unwrapAuth(
        authClient.organization.create({
          name: input.name,
          slug: makeSlug(input.name),
          markShape: input.mark.shape,
          markPalette: input.mark.palette,
        })
      )
      if (!input.logoBlob) return { workspace, logoSent: true }

      let logoSent = false
      try {
        await activate(workspace.id)
        logoSent = await uploadFirstLogo(input.logoBlob, workspace.id)
      } catch {
        // The workspace exists; it keeps its mark.
      }
      return { workspace, logoSent }
    },
    onSuccess: () => refresh(),
  })
}

/** Name and mark of the active workspace (needs `organization.update`). */
export function useUpdateWorkspace() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { name: string } | { mark: Mark }) =>
      unwrapAuth(
        authClient.organization.update({
          data:
            "mark" in input
              ? { markShape: input.mark.shape, markPalette: input.mark.palette }
              : input,
        })
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.workspaceScope }),
        queryClient.invalidateQueries({ queryKey: queryKeys.myWorkspaces }),
      ]),
  })
}

/**
 * Renames the owner's position (owner only). It shows in the members list,
 * the switcher and the invitations, so the whole workspace scope refreshes.
 */
export function useRenameOwnerLabel() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: { label: string }) =>
      (await unwrap(api.api.workspaces["owner-label"].$patch({ json: input })))
        .ownerLabel,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaceScope }),
  })
}

/**
 * Read when a call starts and sent with it: a workspace switched mid-upload must
 * not receive the logo. The editor refuses undo/retry across workspaces.
 */
const workspaceOf = () => getBelievedWorkspaceId() ?? undefined

/**
 * The active workspace's logo calls (need `organization.update`); each resolves
 * once the app shows the change, in the switcher and the lists too.
 */
export function useLogoOps(): ImageOps {
  const queryClient = useQueryClient()

  async function settled(change: Promise<ImageChange>) {
    const result = await change
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaceScope }),
      queryClient.invalidateQueries({ queryKey: queryKeys.myWorkspaces }),
      queryClient.invalidateQueries({ queryKey: queryKeys.ownedWorkspaces }),
    ])
    return result
  }

  return {
    scope: getBelievedWorkspaceId,
    upload: (blob, options) =>
      settled(uploadLogo(blob, { ...options, workspaceId: workspaceOf() })),
    remove: () => settled(removeLogo(workspaceOf())),
    restore: (target) => settled(restoreLogo(target, workspaceOf())),
  }
}

/** Switches the active workspace. Callers navigate afterwards (usually to /app). */
export function useSetActiveWorkspace() {
  const refresh = useRefreshWorkspaces()

  return useMutation({
    mutationFn: (input: { workspaceId: string }) => activate(input.workspaceId),
    onSuccess: () => refresh(),
  })
}

/**
 * Accepts an invitation from the inbox or the invite page. The server only
 * activates the new workspace when I had none, so use `useSetActiveWorkspace` for
 * "Abrir workspace". A caller that activates the workspace right after passes
 * `refresh: false`, so the guards and queries refresh once (in the
 * activation) instead of twice.
 */
export function useAcceptInvitation({
  refresh: refreshAfter = true,
}: { refresh?: boolean } = {}) {
  const refresh = useRefreshWorkspaces()

  return useMutation({
    mutationFn: (input: { invitationId: string }) =>
      unwrapAuth(
        authClient.organization.acceptInvitation({
          invitationId: input.invitationId,
        })
      ),
    onSuccess: () => (refreshAfter ? refresh() : undefined),
  })
}

export function useRejectInvitation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { invitationId: string }) =>
      unwrapAuth(
        authClient.organization.rejectInvitation({
          invitationId: input.invitationId,
        })
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations }),
  })
}

/**
 * Leaves the active workspace (not allowed for its owner, who must transfer it).
 * The server repairs the active workspace for every session and says which one
 * is next; activating it here makes the result certain.
 */
export function useLeaveWorkspace() {
  const refresh = useRefreshWorkspaces()

  return useMutation({
    mutationFn: async () => {
      const result = await unwrap(api.api.workspaces.leave.$post())
      // Left on the server: refresh even if activating the next workspace fails.
      // With none left, the guards go to onboarding.
      try {
        await activate(result.nextWorkspaceId)
      } catch {
        // Done on the server: a failed switch must not read as a failure.
        // The refresh below and the workspace guards recover.
      } finally {
        await refresh()
      }
      return result
    },
  })
}

/** Deletes the active workspace (owner only), after the e-mailed code or a passkey. */
export function useDeleteWorkspace() {
  const refresh = useRefreshWorkspaces()

  return useMutation({
    mutationFn: async (input: { confirmName: string } & ConfirmationProof) => {
      const result = await unwrap(
        api.api.workspaces.current.$delete({ json: input })
      )
      // The workspace is gone on the server: refresh even if activating the next
      // one fails, or the screen would keep showing a deleted workspace.
      try {
        await activate(result.nextWorkspaceId)
      } catch {
        // Done on the server: a failed switch must not read as a failure.
        // The refresh below and the workspace guards recover.
      } finally {
        await refresh()
      }
      return result
    },
  })
}
