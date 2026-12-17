import { Link } from "@tanstack/react-router"
import { ADMIN_ROLE } from "api/admin-shared"
import {
  IconBrightness,
  IconDeviceDesktop,
  IconLogout,
  IconMail,
  IconMoon,
  IconSettings,
  IconShieldLock,
  IconSun,
  IconUser,
} from "@tabler/icons-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"

import { SettingsShortcutHint } from "@/components/shell/settings-shortcut"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import { useTheme } from "@/components/theme-provider"
import { useSignOut } from "@/lib/account/mutations"
import { apiErrorMessage } from "@/lib/api"
import { useSessionUser } from "@/lib/auth/use-session-user"
import { useMyInvitations } from "@/lib/workspaces/queries"
import { toast } from "@/lib/toast"

const ITEM = "h-9 gap-2.5 rounded-lg px-2.5 text-sm max-md:min-h-11"

const THEMES = [
  { value: "light", label: "Claro", icon: IconSun },
  { value: "dark", label: "Escuro", icon: IconMoon },
  { value: "system", label: "Sistema", icon: IconDeviceDesktop },
] as const

type ThemeChoice = (typeof THEMES)[number]["value"]

function isThemeChoice(value: unknown): value is ThemeChoice {
  return THEMES.some((theme) => theme.value === value)
}

/**
 * Theme as one row: a label and a three-way segmented control. The segments
 * are the menu's own radio items (arrow keys move between them, choosing does
 * not close the menu), so the choice shows at once behind the open menu.
 */
function ThemeRow() {
  const { theme, setTheme } = useTheme()

  return (
    <div className="flex h-9 items-center gap-2.5 px-2.5 text-sm max-md:min-h-11">
      <IconBrightness aria-hidden className="size-4 text-muted-foreground" />
      <span id="theme-label">Tema</span>
      <DropdownMenuRadioGroup
        aria-labelledby="theme-label"
        value={theme}
        onValueChange={(value) => {
          if (isThemeChoice(value)) setTheme(value)
        }}
        className="ml-auto flex gap-0.5 rounded-lg bg-muted p-0.5"
      >
        {THEMES.map(({ value, label, icon: Icon }) => (
          <DropdownMenuRadioItem
            key={value}
            value={value}
            aria-label={label}
            closeOnClick={false}
            className="size-7 justify-center rounded-md p-0 text-muted-foreground transition-[background-color,color,box-shadow] duration-150 max-md:size-9 data-checked:bg-card data-checked:text-foreground data-checked:shadow-xs [&>[data-slot=dropdown-menu-radio-item-indicator]]:hidden"
          >
            <Icon aria-hidden className="size-3.5" />
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </div>
  )
}

/**
 * You, in the header's corner: the avatar opens who you are, your three
 * places (account, invitations, settings), the admin area for platform admins,
 * the theme and signing out. A dot
 * on the avatar says an invitation is waiting.
 */
export function UserMenu() {
  const user = useSessionUser()
  const invitations = useMyInvitations()
  const signOut = useSignOut()
  const pending = invitations.data?.length ?? 0

  if (!user) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={
          pending > 0
            ? `Menu da conta, ${pending === 1 ? "1 convite pendente" : `${pending} convites pendentes`}`
            : "Menu da conta"
        }
        className="relative flex size-9 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[popup-open]:ring-2 data-[popup-open]:ring-border max-sm:size-11"
      >
        <MemberAvatar name={user.name} image={user.image} />
        {pending > 0 ? (
          <span
            aria-hidden
            className="absolute top-0.5 right-0.5 size-2.5 rounded-full bg-foreground ring-2 ring-card"
          />
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-68 max-w-[calc(100vw-1.5rem)] rounded-xl p-1.5"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 px-2 py-2">
            <MemberAvatar name={user.name} image={user.image} />
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate text-sm font-medium text-foreground">
                {user.name}
              </span>
              <span className="truncate text-xs font-normal text-muted-foreground">
                {user.email}
              </span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="-mx-1.5" />
        <DropdownMenuGroup>
          <DropdownMenuItem className={ITEM} render={<Link to="/settings/account" />}>
            <IconUser aria-hidden />
            Conta
          </DropdownMenuItem>
          <DropdownMenuItem
            className={ITEM}
            render={<Link to="/settings/invitations" />}
          >
            <IconMail aria-hidden />
            Convites
            {pending > 0 ? (
              <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1.5 font-mono text-[11px] font-medium text-background tabular-nums">
                {pending}
              </span>
            ) : null}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={ITEM}
            render={<Link to="/settings/workspace" />}
          >
            <IconSettings aria-hidden />
            Configurações
            <SettingsShortcutHint />
          </DropdownMenuItem>
          {/* Only admins (set by hand in the database) ever see this. */}
          {user.role === ADMIN_ROLE ? (
            <DropdownMenuItem className={ITEM} render={<Link to="/admin" />}>
              <IconShieldLock aria-hidden />
              Administração
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="-mx-1.5" />
        <ThemeRow />
        <DropdownMenuItem
          className={ITEM}
          disabled={signOut.isPending}
          onClick={() =>
            signOut.mutate(undefined, {
              onError: (error) =>
                toast.error(
                  apiErrorMessage(
                    error,
                    "Não foi possível sair. Tente novamente."
                  )
                ),
            })
          }
        >
          <IconLogout aria-hidden />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
