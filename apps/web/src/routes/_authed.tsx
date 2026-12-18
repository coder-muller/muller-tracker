import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"

import { AppProviders } from "@/components/providers/app-providers"
import { safeNext } from "@/lib/auth/safe-next"
import { getActiveWorkspaceId } from "@/lib/auth/session"
import { useGithubReturn } from "@/lib/github/use-return"
import { RealtimeProvider } from "@/lib/realtime/realtime-provider"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"
import { resolveWorkspaceGate } from "@/lib/workspaces/gate"
import { useWorkspaceChangedRefresh } from "@/lib/workspaces/refresh"
import { setBelievedWorkspaceId } from "@/lib/workspaces/workspace-header"

const ONBOARDING_PATH = "/onboarding"

/**
 * Everything below needs a session; the session is passed down in context.
 *
 * It also gates on workspaces: someone with no active workspace and no
 * membership can only see /onboarding, and someone who has a workspace is
 * never sent there. The guard re-runs after the hooks that change workspaces
 * call `router.invalidate()`.
 */
export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ context, location, preload }) => {
    const found = await context.getSession()

    if (!found) {
      throw redirect({
        to: "/sign-in",
        search: { next: safeNext(location.href) ?? undefined },
        replace: true,
      })
    }

    const { session, hasWorkspace } = await resolveWorkspaceGate(found, {
      preload,
    })
    const onboarding = location.pathname.replace(/\/+$/, "") === ONBOARDING_PATH

    if (!hasWorkspace && !onboarding) {
      throw redirect({ to: ONBOARDING_PATH, replace: true })
    }

    // Right after creating the workspace the person stays to invite their team
    // (`?step=invite`).
    const { step } = location.search as Record<string, unknown>
    const staying = step === "invite"

    if (hasWorkspace && onboarding && !staying) {
      throw redirect({ to: "/inbox", replace: true })
    }

    // A preload is not a visit: only a real navigation updates what the
    // `x-workspace-id` header says this tab is looking at.
    if (!preload) {
      setBelievedWorkspaceId(getActiveWorkspaceId(session))
    }

    return { session }
  },
  component: AuthedLayout,
})

/**
 * The query cache and toaster, only for the signed-in screens, and the live
 * stream: one per tab, for my own lists and the workspace on screen (none on
 * onboarding or the admin, where only my lists are).
 */
function AuthedLayout() {
  const workspaceId = useActiveWorkspaceId()
  return (
    <AppProviders>
      <RealtimeProvider workspaceId={workspaceId}>
        <WorkspaceChangedRefresh />
        <GithubReturn />
        <Outlet />
      </RealtimeProvider>
    </AppProviders>
  )
}

/** A 409 WORKSPACE_CHANGED from any workspace call refreshes the workspaces. */
function WorkspaceChangedRefresh() {
  useWorkspaceChangedRefresh()
  return null
}

/** Where GitHub's callbacks land: say what happened and clean the address. */
function GithubReturn() {
  useGithubReturn()
  return null
}
