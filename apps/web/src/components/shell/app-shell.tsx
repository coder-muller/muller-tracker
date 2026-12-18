import { Suspense, useEffect } from "react"
import { Outlet, useLocation } from "@tanstack/react-router"

import { TooltipProvider } from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"

import { AppHeader } from "@/components/shell/app-header"
import {
  LazyPasskeyNudge,
  preloadPasskeyNudge,
} from "@/components/shell/lazy-passkey-nudge"
import { useSettingsShortcut } from "@/components/shell/settings-shortcut"
import { preloadAuthClient } from "@/lib/auth/lazy-client"
import { whenIdle } from "@/lib/idle"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"
import { useWorkspaceRecovery } from "@/lib/workspaces/use-workspace-recovery"

/**
 * The signed-in frame: one header across the top, the page below. The frame
 * never animates; the page fades in once (150ms, opacity only) when the workspace
 * changes, by keying on it. Settings keep their aside still and fade only
 * their own content (see SettingsLayout). The Trilho (/projects) fills the
 * window and scrolls inside its panes, so the frame is exactly one screen
 * tall there.
 */
export function AppShell() {
  const workspaceId = useActiveWorkspaceId()
  const inTrilho = useLocation({
    select: (location) => location.pathname.startsWith("/projects"),
  })
  useWorkspaceRecovery()
  useSettingsShortcut()
  // Sign-out, switching workspaces and the like call the auth client, which is
  // not on the first-paint path: it loads once the page is idle.
  useEffect(() => whenIdle(preloadAuthClient, 3000), [])
  // The passkey offer is not needed for the first paint either.
  useEffect(() => whenIdle(preloadPasskeyNudge, 1000), [])

  return (
    <TooltipProvider delay={500}>
      <div
        className={cn(
          "flex flex-col bg-background",
          inTrilho ? "h-svh overflow-hidden" : "min-h-svh"
        )}
      >
        <AppHeader />
        <main
          key={workspaceId ?? "none"}
          className={cn(
            "flex min-w-0 flex-1 animate-quiet-fade flex-col",
            inTrilho && "min-h-0"
          )}
        >
          <Outlet />
        </main>
        <Suspense fallback={null}>
          <LazyPasskeyNudge />
        </Suspense>
      </div>
    </TooltipProvider>
  )
}
