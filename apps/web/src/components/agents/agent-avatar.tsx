import { memo, type ComponentType } from "react"
import {
  IconBolt,
  IconBrain,
  IconCode,
  IconCpu,
  IconRobot,
  IconSparkles,
  IconTerminal2,
} from "@tabler/icons-react"

import {
  defaultAgentAvatar,
  type AgentAvatar as Avatar,
  type AgentIcon,
} from "api/tasks-shared"

import { cn } from "@workspace/ui/lib/utils"

import { LogoMark } from "@/components/logo"
import { PALETTES } from "@/components/workspaces/workspace-mark"
import { agentInitials } from "@/lib/agents/avatar"

const color = (step: readonly [number, number, number]) =>
  `oklch(${step[0]} ${step[1]} ${step[2]})`

export const ICONS: Record<
  Exclude<AgentIcon, "initials">,
  ComponentType<{ className?: string; stroke?: number }>
> = {
  robot: IconRobot,
  sparkles: IconSparkles,
  terminal: IconTerminal2,
  code: IconCode,
  cpu: IconCpu,
  bolt: IconBolt,
  brain: IconBrain,
}

/** Below this the badge would be a speck: a ring marks the tile instead. */
const BADGE_MIN_SIZE = 18

/**
 * An agent's face: a rounded tile in its palette with its initials or an icon,
 * and a small badge with the Tracker's mark, so an agent never reads as a
 * person. While it works, the badge's mark sweeps. Decorative: the name is
 * always written beside it.
 */
export const AgentAvatar = memo(function AgentAvatar({
  name,
  avatar,
  size = 20,
  working = false,
  className,
}: {
  name: string
  avatar?: Avatar | null | undefined
  /** Edge of the tile, in px. */
  size?: number
  working?: boolean
  className?: string
}) {
  const spec = avatar ?? defaultAgentAvatar(name)
  const [from, to] = [
    PALETTES[spec.palette].steps[0],
    PALETTES[spec.palette].steps[5],
  ]
  const Icon = spec.icon === "initials" ? null : ICONS[spec.icon]
  const badge = Math.round(size * 0.42)
  const showBadge = size >= BADGE_MIN_SIZE

  return (
    <span
      aria-hidden
      className={cn("relative inline-flex shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <span
        className={cn(
          "grid size-full place-items-center overflow-hidden rounded-[28%] text-white select-none",
          !showBadge &&
            "ring-1 ring-foreground/70 ring-offset-1 ring-offset-background"
        )}
        style={{
          background: `linear-gradient(135deg, ${color(from)}, ${color(to)})`,
          fontSize: size * 0.42,
          fontWeight: 600,
          lineHeight: 1,
        }}
      >
        {Icon ? (
          <Icon className="size-[62%]" stroke={1.9} />
        ) : (
          <span className="tracking-tight">
            {agentInitials(name).slice(0, size >= 28 ? 2 : 1)}
          </span>
        )}
      </span>
      {showBadge ? (
        <span
          className="absolute -right-[3px] -bottom-[3px] grid place-items-center rounded-full bg-foreground text-background ring-2 ring-background"
          style={{ width: badge, height: badge }}
        >
          <LogoMark loading={working} className="size-[62%]" />
        </span>
      ) : null}
    </span>
  )
})
