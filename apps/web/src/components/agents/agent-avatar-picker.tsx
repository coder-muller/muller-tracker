import { useId } from "react"
import { AGENT_ICONS, type AgentAvatar as Avatar } from "api/tasks-shared"

import { cn } from "@workspace/ui/lib/utils"

import { ICONS } from "@/components/agents/agent-avatar"
import {
  PALETTE_KEYS,
  PALETTE_SWATCHES,
  PALETTES,
} from "@/components/workspaces/workspace-mark"
import { AGENT_ICON_LABEL, agentInitials } from "@/lib/agents/avatar"

/**
 * "Aparência": the 10 colours, a hairline, then the icons as plain ink glyphs.
 * The colour lives only in the avatar preview beside the name. Two native
 * radio groups (one Tab stop each, arrows move). Wraps in two lines when narrow.
 */
export function AgentAppearance({
  name,
  value,
  onChange,
  disabled = false,
}: {
  name: string
  value: Avatar
  onChange: (value: Avatar) => void
  disabled?: boolean
}) {
  const id = useId()

  return (
    <div className="flex flex-col gap-x-3 gap-y-1 sm:flex-row sm:items-center">
      <span className="w-16 shrink-0 text-xs text-muted-foreground">
        Aparência
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
        <fieldset
          disabled={disabled}
          aria-label="Cor do agente"
          className="flex items-center border-0 p-0"
        >
          {PALETTE_KEYS.map((palette) => (
            <label
              key={palette}
              title={PALETTES[palette].label}
              className="group/swatch grid h-11 w-7 cursor-pointer place-items-center sm:h-8"
            >
              <input
                type="radio"
                name={`${id}-cor`}
                value={palette}
                checked={value.palette === palette}
                onChange={() => onChange({ ...value, palette })}
                aria-label={PALETTES[palette].label}
                className="peer sr-only"
              />
              <span
                className="size-5 rounded-full shadow-[inset_0_0_0_1px_oklch(0_0_0/0.08)] ring-offset-2 ring-offset-background transition-[box-shadow,scale] duration-150 ease-(--ease-out-strong) group-active/swatch:scale-90 peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 dark:shadow-[inset_0_0_0_1px_oklch(1_0_0/0.1)]"
                style={{ background: PALETTE_SWATCHES[palette] }}
              />
            </label>
          ))}
        </fieldset>
        <span aria-hidden className="h-4 w-px bg-border max-[559px]:hidden" />
        <fieldset
          disabled={disabled}
          aria-label="Ícone do agente"
          className="flex items-center border-0 p-0"
        >
          {AGENT_ICONS.map((icon) => {
            const Glyph = icon === "initials" ? null : ICONS[icon]
            return (
              <label
                key={icon}
                title={AGENT_ICON_LABEL[icon]}
                className="group/icon grid h-11 w-7 cursor-pointer place-items-center sm:h-8"
              >
                <input
                  type="radio"
                  name={`${id}-icone`}
                  value={icon}
                  checked={value.icon === icon}
                  onChange={() => onChange({ ...value, icon })}
                  aria-label={AGENT_ICON_LABEL[icon]}
                  className="peer sr-only"
                />
                <span
                  className={cn(
                    "grid size-7 place-items-center rounded-md text-muted-foreground transition-[background-color,color,scale] duration-150 ease-(--ease-out-strong) group-hover/icon:text-foreground group-active/icon:scale-95 peer-checked:bg-muted peer-checked:text-foreground peer-checked:ring-1 peer-checked:ring-foreground/25 peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50"
                  )}
                >
                  {Glyph ? (
                    <Glyph className="size-4" stroke={1.75} />
                  ) : (
                    <span className="text-[11px] leading-none font-semibold tracking-tight">
                      {agentInitials(name || "Agente").slice(0, 2)}
                    </span>
                  )}
                </span>
              </label>
            )
          })}
        </fieldset>
      </div>
    </div>
  )
}
