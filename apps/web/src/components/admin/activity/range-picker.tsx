import { IconChevronDown } from "@tabler/icons-react"
import type { ActivityRange } from "api/admin-activity"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"

import { SegmentedControl } from "../segmented-control"

import { MORE_RANGE_GROUPS, RANGE_LABELS, SHORTCUT_RANGES } from "./format"

/**
 * The three everyday ranges one click away, and "Mais" as the last segment of
 * the same control. Its menu holds only what is not already on screen; a range
 * picked there joins the control as one more segment (the control's transient
 * segment), so the choice is always visible.
 */
export function RangePicker({
  value,
  onChange,
}: {
  value: ActivityRange
  onChange: (range: ActivityRange) => void
}) {
  const extra = SHORTCUT_RANGES.includes(value) ? null : value
  return (
    <div className="flex h-9 min-w-0 items-stretch rounded-lg border bg-muted/60 p-0.5 max-sm:h-11 max-sm:w-full">
      <SegmentedControl
        aria-label="Período"
        value={value}
        onChange={onChange}
        options={[
          ...SHORTCUT_RANGES.map((range) => ({
            value: range,
            label: RANGE_LABELS[range].short,
            name: RANGE_LABELS[range].name,
          })),
          ...(extra
            ? [
                {
                  value: extra,
                  label: RANGE_LABELS[extra].short,
                  name: RANGE_LABELS[extra].name,
                  transient: true,
                },
              ]
            : []),
        ]}
        className="border-0 bg-transparent p-0 max-sm:flex-1"
        itemClassName="px-3 text-[13px]"
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label="Mais períodos"
              className="flex items-center gap-1 rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition-[color,background-color] duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[popup-open]:bg-card data-[popup-open]:text-foreground data-[popup-open]:shadow-xs"
            />
          }
        >
          Mais
          <IconChevronDown aria-hidden className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) => {
              const range = MORE_RANGE_GROUPS.flat().find(
                (candidate) => candidate === next
              )
              if (range) onChange(range)
            }}
          >
            {MORE_RANGE_GROUPS.map((group, i) => (
              <DropdownMenuGroup key={group[0]}>
                {i > 0 ? <DropdownMenuSeparator /> : null}
                {group.map((range) => (
                  <DropdownMenuRadioItem
                    key={range}
                    value={range}
                    className="h-8 pr-8 whitespace-nowrap max-md:h-11"
                  >
                    {RANGE_LABELS[range].name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
