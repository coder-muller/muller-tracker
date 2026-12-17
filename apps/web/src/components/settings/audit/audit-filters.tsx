import { Fragment, type Ref } from "react"
import { AUDIT_DOMAINS, type AuditAgent } from "api/audit-shared"

import { Button } from "@workspace/ui/components/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { cn } from "@workspace/ui/lib/utils"

import {
  ANY,
  countFilters,
  domainOptions,
  personOptions,
  riskOptions,
  type Option,
} from "@/components/settings/audit/filter-options"
import { FiltersDrawer } from "@/components/settings/audit/filters-drawer"
import { AGENT_ACTOR_PREFIX, type AuditSearch } from "@/lib/audit/search"
import type { WorkspaceMember } from "@/lib/workspaces/types"

/**
 * A compact, borderless choice. It reads as
 * quiet text until a filter is set; then the value turns to ink. The trigger
 * shows the value alone (the label is the accessible name), at a fixed width
 * so choosing never moves its neighbours.
 */
function FilterSelect({
  label,
  value,
  options,
  fallback,
  className,
  onChange,
}: {
  label: string
  value: string
  options: readonly Option[]
  /** What an unknown value reads as (a person who left, members still loading). */
  fallback: string
  className: string
  onChange: (value: string) => void
}) {
  const items = options.map(({ value: key, label: text }) => ({
    value: key,
    label: text,
  }))

  return (
    <Select
      value={value}
      items={items}
      onValueChange={(next) => {
        if (next !== null) onChange(next)
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={cn(
          "border-transparent bg-transparent text-muted-foreground shadow-none hover:bg-muted data-popup-open:bg-muted dark:bg-transparent",
          value !== ANY && "text-foreground",
          className
        )}
      >
        <SelectValue>
          {(current: string) => {
            const option = options.find((item) => item.value === current)
            return (
              <>
                {option?.leading}
                <span className="min-w-0 truncate">
                  {option?.label ?? fallback}
                </span>
              </>
            )
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent
        alignItemWithTrigger={false}
        align="end"
        className="min-w-44"
      >
        {options.map((option, index) => (
          <Fragment key={option.value}>
            {index === 1 ? <SelectSeparator /> : null}
            <SelectItem value={option.value}>
              {option.leading}
              <span className="min-w-0 truncate">{option.label}</span>
            </SelectItem>
          </Fragment>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * The toolbar of the log: its section label on the left, as quiet as the
 * heading of Membros, and the three filters on the right. A phone gets one
 * "Filtros" button that opens a sheet. "Limpar" sits right after the label,
 * where nothing else moves when it appears.
 *
 * `members` is undefined while they load: a chosen person then reads
 * neutrally instead of as someone unknown.
 */
export function AuditFilters({
  search,
  members,
  agents,
  headingRef,
  onChange,
  onClear,
}: {
  search: AuditSearch
  members: readonly WorkspaceMember[] | undefined
  agents: readonly AuditAgent[] | undefined
  headingRef: Ref<HTMLHeadingElement>
  onChange: (patch: AuditSearch) => void
  onClear: () => void
}) {
  const count = countFilters(search)
  const person = personOptions(members ?? [], agents ?? [])
  // What a chosen actor reads as until (or unless) it is found in the lists.
  const personFallback = search.actor?.startsWith(AGENT_ACTOR_PREFIX)
    ? "Agente"
    : members === undefined
      ? "Quem"
      : "Outra pessoa"
  const risk = riskOptions()

  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-0.5 max-md:min-h-11">
      <div className="flex items-center gap-1">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-sm font-medium outline-none"
        >
          Registros
        </h2>
        {count > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="text-muted-foreground max-md:hidden"
          >
            Limpar
          </Button>
        ) : null}
      </div>

      <div className="hidden items-center gap-1 md:flex">
        <FilterSelect
          label="Filtrar por risco"
          value={search.risk ?? ANY}
          options={risk}
          fallback="Todos os riscos"
          className="w-37"
          onChange={(next) =>
            onChange({
              risk: next === "medium" || next === "high" ? next : undefined,
            })
          }
        />
        <FilterSelect
          label="Filtrar por tipo"
          value={search.domain ?? ANY}
          options={domainOptions()}
          fallback="Todos os tipos"
          className="w-36"
          onChange={(next) =>
            onChange({ domain: AUDIT_DOMAINS.find((item) => item === next) })
          }
        />
        <FilterSelect
          label="Filtrar por quem fez"
          value={search.actor ?? ANY}
          options={person}
          fallback={personFallback}
          className="w-48"
          onChange={(next) =>
            onChange({
              actor: person.find((item) => item.value === next && next !== ANY)
                ?.value,
            })
          }
        />
      </div>

      <FiltersDrawer
        search={search}
        members={members}
        agents={agents}
        count={count}
        personFallback={personFallback}
        onChange={onChange}
        onClear={onClear}
      />
    </div>
  )
}
