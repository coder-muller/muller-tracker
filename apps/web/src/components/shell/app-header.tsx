import { Link } from "@tanstack/react-router"

import { LogoMark } from "@/components/logo"
import { SearchPlaceholder } from "@/components/shell/search-placeholder"
import { NewTaskButton } from "@/components/tasks/new-task-button"
import { WorkspaceSwitcher } from "@/components/shell/workspace-switcher"
import { UserMenu } from "@/components/shell/user-menu"
import { siteName } from "@/lib/site"

/**
 * The divider between the brand and the workspace. It is drawn, not typed: the
 * same stroke weight and round caps as the cut in the logo, leaning like
 * the slash between a day and a month.
 */
export function HeaderSlash() {
  return (
    <svg
      viewBox="0 0 16 30"
      aria-hidden
      className="h-7 w-4 shrink-0 text-muted-foreground/40"
    >
      <path
        d="M11.5 4.5 L4.5 25.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}

/**
 * The only chrome of the app: who it is (brand), where you are (workspace), and
 * you (the avatar menu, theme included). Sticky, so it stays a constant
 * anchor while pages scroll beneath it.
 */
export function AppHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-card pt-[env(safe-area-inset-top)]">
      <div className="flex h-14 items-center gap-1 px-3 sm:px-5">
        <Link
          to="/inbox"
          aria-label={`${siteName}, início`}
          className="group/button flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2 font-display text-[15px] font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <LogoMark interactive className="size-5 text-foreground" />
          {/* The mark alone carries the brand on a phone. */}
          <span className="max-sm:hidden">{siteName}</span>
        </Link>
        <HeaderSlash />
        <WorkspaceSwitcher />
        {/* The search sits beside the avatar: a pill on a desk, an icon on a
            phone. Disabled until it arrives; its place is held now. */}
        <div className="flex flex-1 items-center justify-end gap-2 pr-2 pl-2 md:pl-4">
          <SearchPlaceholder />
          <NewTaskButton />
        </div>
        <div className="flex shrink-0 items-center">
          <UserMenu />
        </div>
      </div>
    </header>
  )
}
