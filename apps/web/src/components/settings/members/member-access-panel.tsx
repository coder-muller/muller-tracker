import { useId, type ReactNode } from "react"
import {
  IconArrowsExchange,
  IconLogout,
  IconUserMinus,
} from "@tabler/icons-react"
import type { MemberAccess } from "api/workspaces-shared"

import { Button } from "@workspace/ui/components/button"
import { Switch } from "@workspace/ui/components/switch"
import { cn } from "@workspace/ui/lib/utils"

import { SWIPE_IGNORE } from "@/lib/swipe-ignore"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import {
  PERMISSION_GROUPS,
  PRESET_HINT,
  PRESET_LABEL,
  REASON_OUTRANKED,
  applyPreset,
  changeBlocker,
  customDetail,
  holds,
  outranks,
  presetKeyOf,
  withPermission,
  type Preset,
  type Viewer,
} from "@/lib/workspaces/member-access"
import type { WorkspaceMember } from "@/lib/workspaces/types"

import {
  LockedHint,
  OwnerBadge,
  SavedIndicator,
  YouBadge,
} from "./member-parts"
import { MemberProjectsSection } from "./member-projects-section"
import { Segmented } from "./segmented"

const SINCE_FORMAT = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
})

export { SidePanelShell as MemberAccessShell } from "@/components/settings/side-panel-shell"

// ---------------------------------------------------------------- the body

function SectionLabel({
  children,
  aside,
}: {
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <div className="flex items-baseline justify-between px-1 pb-1.5">
      <span className="text-xs font-medium text-muted-foreground">
        {children}
      </span>
      {aside}
    </div>
  )
}

function PermissionRow({
  label,
  description,
  checked,
  disabled,
  reason,
  onChange,
}: {
  label: string
  description: string
  checked: boolean
  disabled: boolean
  reason?: string | null | undefined
  onChange: (next: boolean) => void
}) {
  const id = useId()
  return (
    <li className="bg-card">
      <LockedHint
        reason={reason}
        className="flex w-full [&>span:last-child]:px-3 [&>span:last-child]:pb-2.5"
      >
        <label
          htmlFor={id}
          className={cn(
            "flex min-h-11 w-full items-start gap-3 px-3 py-2.5",
            disabled
              ? "cursor-not-allowed"
              : "cursor-pointer active:bg-muted/70 [@media(hover:hover)]:hover:bg-muted/50"
          )}
        >
          <span
            className={cn(
              "flex min-w-0 flex-1 flex-col gap-0.5",
              disabled && "opacity-60"
            )}
          >
            <span className="text-sm font-medium text-pretty">{label}</span>
            <span className="text-xs text-pretty text-muted-foreground">
              {description}
            </span>
          </span>
          <Switch
            id={id}
            checked={checked}
            disabled={disabled}
            onCheckedChange={onChange}
            className="mt-0.5"
          />
        </label>
      </LockedHint>
    </li>
  )
}

export type MemberAccessPanelProps = {
  member: WorkspaceMember
  /** The member's access as the viewer reads it (never null here). */
  access: MemberAccess
  ownerLabel: string
  viewer: Viewer
  /** Viewer may change other people's access (`member.update`). */
  canUpdate: boolean
  /** Viewer may remove members (`member.delete`). */
  canDelete: boolean
  savedVersion: number
  onChange: (access: MemberAccess) => void
  onTransfer: (member: WorkspaceMember) => void
  onRemove: (member: WorkspaceMember) => void
  onLeave: () => void
}

export function MemberAccessPanel({
  member,
  access,
  ownerLabel,
  viewer,
  canUpdate,
  canDelete,
  savedVersion,
  onChange,
  onTransfer,
  onRemove,
  onLeave,
}: MemberAccessPanelProps) {
  const isSelf = member.isMe
  const editable = canUpdate && !isSelf && !member.isOwner
  const readOnly = !editable

  const preset: Preset = presetKeyOf(access)

  const blockedFull =
    changeBlocker(viewer, access, applyPreset("full")) !== null
  const blockedBasic =
    changeBlocker(viewer, access, applyPreset("basic")) !== null

  const canTransfer = viewer.isOwner && !member.isOwner && !isSelf
  const canRemove = canDelete && !member.isOwner && !isSelf
  const removeBlocked = canRemove && !outranks(viewer, access)
  const canLeave = isSelf && !member.isOwner

  const note = member.isOwner
    ? "Tem todas as permissões, sempre."
    : isSelf
      ? "Só quem gerencia membros pode mudar seu acesso."
      : readOnly
        ? "Você não pode mudar o acesso de outras pessoas."
        : null

  const hasFooter = canTransfer || canRemove || canLeave

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-4 py-6 pr-16 pl-5 sm:pl-6">
        <div className="flex items-center gap-4">
          <MemberAvatar
            name={member.name}
            image={member.image}
            className="size-14 text-lg"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2
              title={member.name}
              className="line-clamp-2 text-lg leading-tight font-semibold tracking-tight break-words"
            >
              {member.name}
            </h2>
            <span className="text-sm [overflow-wrap:anywhere] text-muted-foreground">
              {member.email}
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-muted-foreground">
          {member.isOwner ? <OwnerBadge label={ownerLabel} /> : null}
          {isSelf ? <YouBadge /> : null}
          <span>
            No workspace desde {SINCE_FORMAT.format(new Date(member.createdAt))}
          </span>
          {editable ? (
            <SavedIndicator version={savedVersion} className="ml-auto" />
          ) : null}
        </div>
      </header>

      <div
        {...SWIPE_IGNORE}
        className="flex min-h-0 flex-1 [scrollbar-width:thin] flex-col gap-6 overflow-y-auto overscroll-contain border-t px-5 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6"
      >
        {note ? (
          <p className="rounded-xl bg-muted/60 px-3.5 py-3 text-sm text-pretty text-muted-foreground">
            {note}
          </p>
        ) : null}

        {member.isOwner ? null : (
          <>
            <section
              aria-label="Nível de acesso"
              className="flex flex-col gap-2"
            >
              <Segmented<Preset>
                value={preset}
                readOnly={readOnly}
                label="Nível de acesso"
                className="h-11 sm:h-10 sm:pointer-coarse:h-11"
                options={[
                  {
                    value: "basic",
                    label: PRESET_LABEL.basic,
                    disabled: blockedBasic && preset !== "basic",
                    ...(blockedBasic
                      ? { title: "Tem acesso que você não pode remover." }
                      : {}),
                  },
                  {
                    value: "full",
                    label: PRESET_LABEL.full,
                    disabled: blockedFull && preset !== "full",
                    ...(blockedFull
                      ? { title: "Você não tem todo o acesso." }
                      : {}),
                  },
                  {
                    value: "custom",
                    label: PRESET_LABEL.custom,
                    passive: true,
                  },
                ]}
                onChange={(next) => {
                  if (next === "custom") return
                  onChange(applyPreset(next))
                }}
              />
              <p
                aria-live="polite"
                className="min-h-10 px-1 text-[13px] text-pretty text-muted-foreground"
              >
                {preset === "custom"
                  ? customDetail(access)
                  : PRESET_HINT[preset]}
                {editable && (blockedFull || blockedBasic) ? (
                  <span className="mt-1 block">
                    Alguns níveis ficam indisponíveis porque você não tem todo o
                    acesso.
                  </span>
                ) : null}
              </p>
            </section>

            {/* "Acesso total" sees every project: nothing to choose. Someone
                limited to some projects does not read what others see. */}
            {preset === "full" || !viewer.seesAllProjects ? null : (
              <MemberProjectsSection member={member} editable={editable} />
            )}

            {PERMISSION_GROUPS.map((group) => (
              <section
                key={group.id}
                aria-label={group.label}
                className="flex flex-col"
              >
                <SectionLabel>{group.label}</SectionLabel>
                <ul className="divide-y overflow-hidden rounded-xl border">
                  {group.items.map((item) => {
                    const on = holds(access.permissions, item.key)
                    const blocker = changeBlocker(
                      viewer,
                      access,
                      withPermission(access, item.key, !on)
                    )
                    return (
                      <PermissionRow
                        key={item.key}
                        label={item.label}
                        description={item.description}
                        checked={on}
                        disabled={readOnly || blocker !== null}
                        reason={readOnly ? null : blocker}
                        onChange={(next) =>
                          onChange(withPermission(access, item.key, next))
                        }
                      />
                    )
                  })}
                </ul>
              </section>
            ))}
          </>
        )}

        {hasFooter ? (
          <div className="mt-2 flex flex-col gap-1 border-t pt-4">
            {canTransfer ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => onTransfer(member)}
                className="h-auto min-h-11 w-full justify-start py-2 text-left whitespace-normal"
              >
                <IconArrowsExchange aria-hidden />
                Tornar {ownerLabel.toLocaleLowerCase("pt-BR")} do workspace
              </Button>
            ) : null}
            {canRemove ? (
              <LockedHint
                reason={removeBlocked ? REASON_OUTRANKED : null}
                className="w-full [&>button]:w-full"
              >
                <Button
                  type="button"
                  variant="ghost"
                  disabled={removeBlocked}
                  onClick={() => onRemove(member)}
                  className="h-auto min-h-11 w-full justify-start py-2 text-left whitespace-normal text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <IconUserMinus aria-hidden />
                  Remover do workspace
                </Button>
              </LockedHint>
            ) : null}
            {canLeave ? (
              <Button
                type="button"
                variant="ghost"
                onClick={onLeave}
                className="h-auto min-h-11 w-full justify-start py-2 text-left whitespace-normal text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <IconLogout aria-hidden />
                Sair do workspace
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
