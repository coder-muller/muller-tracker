import { useId, useState } from "react"
import { IconAdjustmentsHorizontal, IconCheck } from "@tabler/icons-react"
import { AUDIT_DOMAINS, type AuditAgent } from "api/audit-shared"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@workspace/ui/components/drawer"
import { cn } from "@workspace/ui/lib/utils"

import { SWIPE_IGNORE } from "@/lib/swipe-ignore"
import {
  ANY,
  domainOptions,
  personOptions,
  riskOptions,
  type Option,
} from "@/components/settings/audit/filter-options"
import type { AuditSearch } from "@/lib/audit/search"
import type { WorkspaceMember } from "@/lib/workspaces/types"

/**
 * One group of choices as a native radio group (arrow keys, one tab stop),
 * each choice a 44px settings-style row with a check on the right.
 */
function Group({
  title,
  name,
  value,
  options,
  onChange,
}: {
  title: string
  name: string
  value: string
  options: readonly Option[]
  onChange: (value: string) => void
}) {
  const titleId = useId()

  return (
    <div
      role="radiogroup"
      aria-labelledby={titleId}
      className="flex flex-col gap-0.5"
    >
      <span
        id={titleId}
        className="px-3 pt-4 pb-1 text-xs font-medium text-muted-foreground"
      >
        {title}
      </span>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <label
            key={option.value}
            // A tap or a drag on a choice must never start the sheet's swipe.
            {...SWIPE_IGNORE}
            className={cn(
              "relative flex min-h-11 w-full touch-manipulation items-center gap-2.5 rounded-lg px-3 text-sm select-none active:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
              selected && "bg-muted/60 font-medium"
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={() => onChange(option.value)}
              className="absolute inset-0 size-full cursor-pointer appearance-none rounded-lg outline-none"
            />
            {option.leading}
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            <IconCheck
              aria-hidden
              className={cn("size-4 shrink-0", !selected && "invisible")}
            />
          </label>
        )
      })}
    </div>
  )
}

/**
 * Phone only: the filters live behind one button, in a bottom sheet of
 * 44px rows. A choice applies at once (the list behind updates); "Concluir"
 * just closes.
 */
export function FiltersDrawer({
  search,
  members,
  agents,
  count,
  personFallback,
  onChange,
  onClear,
}: {
  search: AuditSearch
  members: readonly WorkspaceMember[] | undefined
  agents: readonly AuditAgent[] | undefined
  /** How many filters are set. */
  count: number
  personFallback: string
  onChange: (patch: AuditSearch) => void
  onClear: () => void
}) {
  const [open, setOpen] = useState(false)

  const people = personOptions(members ?? [], agents ?? [])
  // A person who left is still in the log (and in a shared link): keep the
  // choice visible and checked.
  if (
    search.actor !== undefined &&
    !people.some((o) => o.value === search.actor)
  ) {
    people.push({ value: search.actor, label: personFallback })
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="gap-2 max-md:h-11 md:hidden"
      >
        <IconAdjustmentsHorizontal aria-hidden data-icon="inline-start" />
        Filtros
        {count > 0 ? (
          <Badge variant="secondary" className="min-w-5 font-mono tabular-nums">
            {count}
            <span className="sr-only">
              {count === 1 ? " filtro ativo" : " filtros ativos"}
            </span>
          </Badge>
        ) : null}
      </Button>

      <Drawer open={open} onOpenChange={setOpen} showSwipeHandle>
        <DrawerContent className="bg-card data-[swipe-direction=down]:rounded-t-2xl">
          <DrawerHeader className="flex-row items-center justify-between pt-1 text-left">
            <DrawerTitle className="text-base">Filtros</DrawerTitle>
            <DrawerDescription className="sr-only">
              Escolha o risco, o tipo de registro e a pessoa.
            </DrawerDescription>
            {/* Always laid out: it appears by turning visible. */}
            <Button
              type="button"
              variant="ghost"
              aria-hidden={count === 0}
              tabIndex={count === 0 ? -1 : undefined}
              onClick={onClear}
              className={cn(
                "text-muted-foreground max-md:h-11",
                count === 0 && "invisible"
              )}
            >
              Limpar
            </Button>
          </DrawerHeader>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
            <Group
              title="Risco"
              name="audit-risk"
              value={search.risk ?? ANY}
              options={riskOptions()}
              onChange={(next) =>
                onChange({
                  risk: next === "medium" || next === "high" ? next : undefined,
                })
              }
            />
            <Group
              title="Tipo"
              name="audit-domain"
              value={search.domain ?? ANY}
              options={domainOptions()}
              onChange={(next) =>
                onChange({
                  domain: AUDIT_DOMAINS.find((item) => item === next),
                })
              }
            />
            <Group
              title="Pessoa"
              name="audit-actor"
              value={search.actor ?? ANY}
              options={people}
              onChange={(next) =>
                onChange({
                  actor: next === ANY ? undefined : next,
                })
              }
            />
          </div>

          <DrawerFooter className="pt-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
            <DrawerClose render={<Button type="button" className="h-11" />}>
              Concluir
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  )
}
