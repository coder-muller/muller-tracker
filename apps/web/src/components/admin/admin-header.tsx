import { Link } from "@tanstack/react-router"

import { LogoMark } from "@/components/logo"
import { HeaderSlash } from "@/components/shell/app-header"
import { UserMenu } from "@/components/shell/user-menu"
import { siteName } from "@/lib/site"

/**
 * The app header's anatomy with the workspace switcher swapped for where you
 * are: the brand leads back to the inbox, and "Administração" sits where
 * a workspace's name would, so this area never reads as one of the workspaces.
 */
export function AdminHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-card pt-[env(safe-area-inset-top)]">
      <div className="flex h-14 items-center gap-1 px-3 sm:px-5">
        <Link
          to="/inbox"
          aria-label={`${siteName}, voltar à caixa de entrada`}
          className="group/button flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2 font-display text-[15px] font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <LogoMark interactive className="size-5 text-foreground" />
          <span className="max-sm:hidden">{siteName}</span>
        </Link>
        <HeaderSlash />
        <span className="truncate px-1.5 text-sm font-medium">
          Administração
        </span>
        <div className="ml-auto flex shrink-0 items-center">
          <UserMenu />
        </div>
      </div>
    </header>
  )
}
