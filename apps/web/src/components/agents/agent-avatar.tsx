import { memo, useState, type ComponentType, type CSSProperties } from "react"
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

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"

import { LogoMark } from "@/components/logo"
import { PALETTES } from "@/components/workspaces/workspace-mark"
import { agentInitials } from "@/lib/agents/avatar"

import "./agent-avatar.css"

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

const FOCUS_RING =
  "rounded-[28%] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"

/**
 * An agent's face: a rounded tile in its palette with its initials or an icon,
 * and a small badge with the Tracker's mark, so an agent never reads as a
 * person. While it works the roles swap: the sweeping mark is the big element
 * and the tile the badge; a fine pointer over it trades them back.
 *
 * With `label` (one string per line) the face has a tooltip on hover and on
 * focus, and the label is its accessible name. Without it the face is
 * decorative and the name is written beside it. The tooltip is mounted only
 * where a label is given, so a list mounts one per working agent, not per row.
 */
export const AgentAvatar = memo(function AgentAvatar({
  name,
  avatar,
  size = 20,
  working = false,
  className,
  label,
  focusable = false,
  open = false,
}: {
  name: string
  avatar?: Avatar | null | undefined
  /** Edge of the tile, in px. */
  size?: number
  working?: boolean
  className?: string
  /** The tooltip's lines: the agent's name first, then the details. */
  label?: readonly string[] | undefined
  /** A focus stop of its own, for an avatar that is not inside a button. */
  focusable?: boolean
  /** Keeps the tooltip open while the element holding the avatar has focus. */
  open?: boolean
}) {
  const [hovered, setHovered] = useState(false)
  const spec = avatar ?? defaultAgentAvatar(name)
  const [from, to] = [
    PALETTES[spec.palette].steps[0],
    PALETTES[spec.palette].steps[5],
  ]
  const Icon = spec.icon === "initials" ? null : ICONS[spec.icon]
  const badge = Math.round(size * 0.42)
  const showBadge = size >= BADGE_MIN_SIZE
  // Working: the mark is the big element and the tile the badge (see the CSS).
  const swap = working && showBadge
  const access = label
    ? {
        role: "img",
        "aria-label": label.join(". "),
        tabIndex: focusable ? 0 : undefined,
      }
    : { "aria-hidden": true as const }

  // Too small for a badge: the sweeping mark alone says "working".
  const face =
    working && !showBadge ? (
      <span
        {...access}
        className={cn(
          "inline-flex shrink-0 text-foreground",
          focusable && FOCUS_RING,
          className
        )}
        style={{ width: size, height: size }}
      >
        <LogoMark loading className="size-full" />
      </span>
    ) : (
      <span
        {...access}
        data-swap={swap ? "" : undefined}
        className={cn(
          "agent-avatar relative inline-flex shrink-0",
          focusable && FOCUS_RING,
          className
        )}
        style={
          {
            width: size,
            height: size,
            "--s": badge / size,
            "--ring": `${2 / (badge / size)}px`,
          } as CSSProperties
        }
      >
        <span
          className={cn(
            "agent-avatar-tile grid size-full place-items-center overflow-hidden rounded-[28%] text-white select-none",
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
        {swap ? (
          <span className="agent-avatar-mark text-foreground">
            <LogoMark loading className="size-full" />
          </span>
        ) : showBadge ? (
          <span
            className="absolute -right-[3px] -bottom-[3px] grid place-items-center rounded-full bg-foreground text-background ring-2 ring-background"
            style={{ width: badge, height: badge }}
          >
            <LogoMark loading={working} className="size-[62%]" />
          </span>
        ) : null}
      </span>
    )

  if (!label) return face
  return (
    <Tooltip open={hovered || open} onOpenChange={setHovered}>
      <TooltipTrigger render={face} />
      <TooltipContent className="flex-col items-start gap-0.5">
        {label.map((line, index) => (
          <span key={line} className={index === 0 ? "font-medium" : undefined}>
            {line}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  )
})
