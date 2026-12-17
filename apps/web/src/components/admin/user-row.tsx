import { AnimatePresence, m, type Variants } from "motion/react"
import {
  IconBan,
  IconDots,
  IconLogout2,
  IconRestore,
  IconUserX,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"

import { formatFull } from "@/components/settings/members/format"
import { LAYOUT_TRANSITION } from "@/components/settings/members/row-motion"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import type { AdminUser } from "@/lib/admin/queries"
import { EASE_OUT_STRONG } from "@/lib/motion"

import { banUntil, sessionsLabel } from "./format"

export type UserRowActions = {
  onBan: (user: AdminUser) => void
  onUnban: (user: AdminUser) => void
  onRevoke: (user: AdminUser) => void
  onRemove: (user: AdminUser) => void
}

const TAG =
  "shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] leading-none font-medium text-muted-foreground"

/**
 * The status swaps in place when an action lands (suspended, sessions
 * ended): the old one blurs out while the new one rises 4px into focus,
 * 200ms on the interface's ease-out. It is the only motion a row has besides
 * leaving. Reduced motion: a plain cross-fade.
 */
function statusVariants(reduce: boolean): Variants {
  return {
    hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 4, filter: "blur(4px)" },
    show: {
      opacity: 1,
      y: 0,
      filter: "blur(0px)",
      transition: { duration: 0.2, ease: EASE_OUT_STRONG },
    },
    exit: reduce
      ? { opacity: 0, transition: { duration: 0.12 } }
      : {
          opacity: 0,
          filter: "blur(4px)",
          transition: { duration: 0.12, ease: EASE_OUT_STRONG },
        },
  }
}

function Status({ user, reduce }: { user: AdminUser; reduce: boolean }) {
  const until = user.ban ? banUntil(user.ban.expiresAt) : null
  const key = user.ban
    ? `ban:${user.ban.expiresAt ?? "∞"}`
    : `s:${user.sessions}`

  return (
    <span className="relative flex shrink-0 justify-end md:w-40">
      <AnimatePresence initial={false} mode="popLayout">
        <m.span
          key={key}
          variants={statusVariants(reduce)}
          initial="hidden"
          animate="show"
          exit="exit"
          className="flex items-center"
        >
          {user.ban ? (
            <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-foreground/15 px-2 text-xs font-medium whitespace-nowrap">
              <IconBan aria-hidden className="size-3.5" />
              Suspensa
              {until ? (
                <span className="font-normal text-muted-foreground max-sm:hidden">
                  {until}
                </span>
              ) : null}
            </span>
          ) : (
            <span
              className={
                user.sessions > 0
                  ? "text-xs whitespace-nowrap text-foreground tabular-nums"
                  : "text-xs whitespace-nowrap text-muted-foreground"
              }
            >
              {sessionsLabel(user.sessions)}
            </span>
          )}
        </m.span>
      </AnimatePresence>
    </span>
  )
}

/**
 * One account: the initials (never the photo, to show as little as
 * possible), the name and masked e-mail leading, the status trailing, and
 * the actions behind the dots. Admins, the viewer included, have no menu:
 * nobody here acts on an admin.
 */
export function UserRow({
  user,
  instant,
  reduce,
  variants,
  actions,
}: {
  user: AdminUser
  instant: boolean
  reduce: boolean
  variants: Variants
  actions: UserRowActions
}) {
  return (
    <m.li
      layout={reduce || instant ? false : "position"}
      transition={LAYOUT_TRANSITION}
      variants={variants}
      initial={false}
      animate="show"
      exit="exit"
      className="flex min-h-16 items-center gap-3 bg-card px-4 py-3 sm:px-5 md:gap-3.5"
    >
      <MemberAvatar name={user.name} />

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="truncate text-sm font-medium"
            title={`Conta criada em ${formatFull(user.createdAt)}`}
          >
            {user.name}
          </span>
          {user.isMe ? <span className={TAG}>Você</span> : null}
          {user.isAdmin && !user.isMe ? (
            <span className={TAG}>Admin</span>
          ) : null}
        </div>
        <span className="truncate text-[13px] text-muted-foreground">
          {user.email}
        </span>
      </div>

      <Status user={user} reduce={reduce} />

      {user.isAdmin ? (
        // Keeps every status on one edge.
        <span aria-hidden className="size-11 shrink-0 md:size-8" />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Ações para ${user.name}`}
                data-user-actions={user.id}
                className="max-md:size-11"
              />
            }
          >
            <IconDots aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {user.ban?.reason ? (
              <>
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="grid gap-0.5 py-1.5 font-normal">
                    <span className="text-xs text-muted-foreground">
                      Motivo da suspensão
                    </span>
                    <span className="text-sm text-pretty [overflow-wrap:anywhere] text-foreground">
                      {user.ban.reason}
                    </span>
                  </DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            ) : null}
            {user.ban ? (
              <DropdownMenuItem onClick={() => actions.onUnban(user)}>
                <IconRestore aria-hidden />
                Reativar conta
              </DropdownMenuItem>
            ) : (
              <>
                <DropdownMenuItem onClick={() => actions.onBan(user)}>
                  <IconBan aria-hidden />
                  Suspender conta…
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={user.sessions === 0}
                  onClick={() => actions.onRevoke(user)}
                >
                  <IconLogout2 aria-hidden />
                  Encerrar sessões…
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={user.ownsSharedWorkspace}
              onClick={() => actions.onRemove(user)}
              className="items-start"
            >
              <IconUserX aria-hidden className="mt-0.5" />
              <span className="grid gap-0.5">
                Remover conta…
                {user.ownsSharedWorkspace ? (
                  <span className="text-xs text-pretty text-muted-foreground">
                    Dono de um workspace com outros membros. Suspenda em vez
                    disso.
                  </span>
                ) : null}
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </m.li>
  )
}
