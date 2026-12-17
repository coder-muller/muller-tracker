import { ACCESS_PRESET_KEYS, type AccessPresetKey } from "api/workspaces-shared"

import { cn } from "@workspace/ui/lib/utils"

import { PRESET_HINT, PRESET_LABEL } from "@/lib/workspaces/member-access"

/**
 * Básico or Acesso total, as two side by side options. A radio group, so it
 * is one tab stop and the arrows move the choice. The hint under it follows
 * the choice; each option is 44px tall on a phone.
 */
export function PresetPicker({
  value,
  onValueChange,
  disabled,
  id,
  "aria-labelledby": labelledBy,
  "aria-invalid": invalid,
}: {
  value: AccessPresetKey
  onValueChange: (preset: AccessPresetKey) => void
  disabled?: boolean
  id?: string
  "aria-labelledby"?: string
  "aria-invalid"?: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div
        id={id}
        role="radiogroup"
        aria-labelledby={labelledBy}
        aria-invalid={invalid}
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
      >
        {ACCESS_PRESET_KEYS.map((key) => {
          const selected = key === value
          return (
            <button
              key={key}
              type="button"
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a segmented control: styled buttons, one tab stop, arrow keys
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              onClick={() => onValueChange(key)}
              onKeyDown={(event) => {
                const step =
                  event.key === "ArrowRight" || event.key === "ArrowDown"
                    ? 1
                    : event.key === "ArrowLeft" || event.key === "ArrowUp"
                      ? -1
                      : 0
                if (step === 0) return
                event.preventDefault()
                const next =
                  ACCESS_PRESET_KEYS[
                    (ACCESS_PRESET_KEYS.indexOf(key) +
                      step +
                      ACCESS_PRESET_KEYS.length) %
                      ACCESS_PRESET_KEYS.length
                  ]
                if (!next) return
                onValueChange(next)
                const group = event.currentTarget.parentElement
                requestAnimationFrame(() =>
                  group
                    ?.querySelector<HTMLElement>('[aria-checked="true"]')
                    ?.focus()
                )
              }}
              className={cn(
                "h-11 rounded-md px-3 text-sm font-medium transition-[background-color,color,box-shadow] duration-150 ease-out outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 md:h-9",
                selected
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground active:text-foreground md:hover:text-foreground"
              )}
            >
              {PRESET_LABEL[key]}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground">{PRESET_HINT[value]}</p>
    </div>
  )
}
