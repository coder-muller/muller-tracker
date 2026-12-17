import type { ComponentType, CSSProperties } from "react"
import { Link, Outlet, useLocation } from "@tanstack/react-router"
import {
  IconAdjustmentsHorizontal,
  IconArrowLeft,
  IconFolders,
  IconHistory,
  IconMail,
  IconMenu2,
  IconRobot,
  IconUser,
  IconUsers,
} from "@tabler/icons-react"

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@workspace/ui/components/sidebar"

import {
  can,
  useCurrentWorkspace,
  useMyInvitations,
} from "@/lib/workspaces/queries"
import type { CurrentWorkspace } from "@/lib/workspaces/types"

type SettingsPath =
  | "/settings/workspace"
  | "/settings/members"
  | "/settings/projects"
  | "/settings/agents"
  | "/settings/audit"
  | "/settings/account"
  | "/settings/invitations"

type NavEntry = {
  to: SettingsPath
  label: string
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>
  /** Hidden from people who cannot open the screen. */
  visible?: (me: CurrentWorkspace["me"]) => boolean
  badge?: "invitations"
}

/**
 * Two groups, by whose settings they are: the workspace's (shared by everyone in
 * it) and yours (follow you across workspaces).
 */
const GROUPS: readonly { label: string; entries: readonly NavEntry[] }[] = [
  {
    label: "Workspace",
    entries: [
      {
        to: "/settings/workspace",
        label: "Geral",
        icon: IconAdjustmentsHorizontal,
      },
      { to: "/settings/members", label: "Membros", icon: IconUsers },
      { to: "/settings/projects", label: "Projetos", icon: IconFolders },
      { to: "/settings/agents", label: "Agentes", icon: IconRobot },
      {
        to: "/settings/audit",
        label: "Auditoria",
        icon: IconHistory,
        visible: (me) => can(me, "audit", "read"),
      },
    ],
  },
  {
    label: "Você",
    entries: [
      { to: "/settings/account", label: "Conta", icon: IconUser },
      {
        to: "/settings/invitations",
        label: "Convites",
        icon: IconMail,
        badge: "invitations",
      },
    ],
  },
]

/** A touch taller than the sidebar's 32px default, as asked. */
const ITEM = "h-10 gap-2.5 rounded-lg px-2.5"

/** 240px, the width the settings aside always had. */
const SIDEBAR_STYLE: CSSProperties & Record<"--sidebar-width", string> = {
  "--sidebar-width": "15rem",
}

/** The sidebar sits under the 56px app header instead of over it. */
const HEADER_OFFSET = "top-14! h-[calc(100svh-3.5rem)]!"

function useEntries() {
  const me = useCurrentWorkspace().data?.me
  return GROUPS.map((group) => ({
    label: group.label,
    // Until permissions load, gated entries wait rather than flash in and out.
    entries: group.entries.filter((entry) =>
      entry.visible ? (me ? entry.visible(me) : false) : true
    ),
  }))
}

function PendingCount({ value }: { value: number }) {
  if (value === 0) return null
  return (
    <SidebarMenuBadge className="top-1/2! right-2.5 -translate-y-1/2 rounded-full bg-foreground font-mono text-[11px] text-background tabular-nums peer-hover/menu-button:text-background peer-data-active/menu-button:text-background">
      {value}
      <span className="sr-only">
        {value === 1 ? " pendente" : " pendentes"}
      </span>
    </SidebarMenuBadge>
  )
}

/**
 * The list itself, the same on a desktop (beside the page) and on a phone
 * (in the drawer). Choosing a section on a phone closes the drawer.
 */
function SettingsNav({ pathname }: { pathname: string }) {
  const groups = useEntries()
  const pending = useMyInvitations().data?.length ?? 0
  const { isMobile, setOpenMobile } = useSidebar()
  const close = () => {
    if (isMobile) setOpenMobile(false)
  }

  return (
    <SidebarContent className="py-4">
      <nav aria-label="Configurações" className="flex flex-col gap-2">
        {/* The brand in the header also goes home, but not everyone reads a
          logo as a link: this says it in words. */}
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                className={`${ITEM} text-muted-foreground`}
                render={<Link to="/inbox" onClick={close} />}
              >
                <IconArrowLeft aria-hidden />
                <span>Voltar ao app</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>

        {groups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel className="px-2.5">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.entries.map((entry) => {
                  const active = pathname === entry.to
                  const Icon = entry.icon
                  return (
                    <SidebarMenuItem key={entry.to}>
                      <SidebarMenuButton
                        isActive={active}
                        className={ITEM}
                        render={
                          <Link
                            to={entry.to}
                            aria-current={active ? "page" : undefined}
                            onClick={close}
                          />
                        }
                      >
                        <Icon aria-hidden />
                        <span>{entry.label}</span>
                      </SidebarMenuButton>
                      {entry.badge === "invitations" ? (
                        <PendingCount value={pending} />
                      ) : null}
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </nav>
    </SidebarContent>
  )
}

/** Phone only: where you are, and the way to the other sections. */
function MobileSectionBar({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar()
  const current = GROUPS.flatMap((group) => group.entries).find(
    (entry) => entry.to === pathname
  )

  return (
    <div className="border-b px-2 py-1.5 md:hidden">
      <button
        type="button"
        onClick={() => setOpenMobile(true)}
        aria-label={`Seções das configurações. Atual: ${current?.label ?? ""}`}
        className="flex h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted"
      >
        <IconMenu2 aria-hidden className="size-4 text-muted-foreground" />
        {current?.label ?? "Configurações"}
      </button>
    </div>
  )
}

/**
 * Settings: the shadcn sidebar on the leading edge, under the app header and
 * always open (the place you are in is the raised row), the page on the
 * right. Only the page fades when you switch sections. On a phone the same
 * sidebar opens as a drawer from a bar that names the current section.
 */
export function SettingsLayout() {
  const pathname = useLocation({ select: (location) => location.pathname })

  return (
    <SidebarProvider
      // Always open on a desktop: there is no trigger to bring it back.
      open
      onOpenChange={() => undefined}
      className="min-h-0 flex-1"
      style={SIDEBAR_STYLE}
    >
      <Sidebar className={HEADER_OFFSET}>
        <SettingsNav pathname={pathname} />
      </Sidebar>

      <div className="flex min-w-0 flex-1 flex-col">
        <MobileSectionBar pathname={pathname} />
        <div
          key={pathname}
          // Every settings page gets the same column: 672px, centered in the
          // workspace beside the sidebar, 40px between its groups. Set here once
          // so the pages cannot drift apart.
          className="min-w-0 flex-1 animate-quiet-fade px-4 py-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] *:max-w-2xl *:gap-10 md:px-10 md:py-10"
        >
          <Outlet />
        </div>
      </div>
    </SidebarProvider>
  )
}
