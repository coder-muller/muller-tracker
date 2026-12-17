import { useMemo, useState, type Ref } from "react"
import { AnimatePresence, useReducedMotion } from "motion/react"
import { IconSearch } from "@tabler/icons-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group"

import type { WorkspaceMember } from "@/lib/workspaces/types"

import { normalize } from "./format"
import { MemberRow } from "./member-row"
import { rowVariants } from "./row-motion"

/** Below this, a search box is more noise than help. */
const SEARCH_FROM = 6

export function MembersSection({
  members,
  hidden,
  ownerLabel,
  listRef,
  registerButton,
  onOpen,
}: {
  members: WorkspaceMember[]
  /** Ids already removed by the viewer: they collapse before the refetch. */
  hidden: ReadonlySet<string>
  ownerLabel: string
  listRef: Ref<HTMLUListElement>
  registerButton: (id: string, node: HTMLButtonElement | null) => void
  onOpen: (id: string) => void
}) {
  const reduce = useReducedMotion() ?? false
  const variants = useMemo(() => rowVariants(reduce), [reduce])
  const [query, setQuery] = useState("")

  const visible = members.filter((member) => !hidden.has(member.id))
  const term = normalize(query)
  const searching = term !== ""
  const shown = searching
    ? visible.filter(
        (member) =>
          normalize(member.name).includes(term) ||
          normalize(member.email).includes(term)
      )
    : visible

  return (
    <section aria-labelledby="members-title" className="flex flex-col gap-2.5">
      <div className="flex min-h-9 items-center justify-between gap-4 px-0.5">
        <h2
          id="members-title"
          tabIndex={-1}
          className="text-sm font-medium outline-none"
        >
          Membros{" "}
          <span className="ml-1 font-mono text-xs font-normal text-muted-foreground tabular-nums">
            {visible.length}
          </span>
        </h2>
        {visible.length > SEARCH_FROM || query !== "" ? (
          <InputGroup className="max-w-56 max-md:h-11">
            <InputGroupAddon>
              <IconSearch aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={query}
              placeholder="Buscar"
              aria-label="Buscar membros por nome ou e-mail"
              autoComplete="off"
              className="max-md:text-base"
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
        ) : null}
      </div>

      <ul
        ref={listRef}
        tabIndex={-1}
        aria-label="Membros do workspace"
        className="relative divide-y overflow-hidden rounded-xl border bg-card text-card-foreground outline-none"
      >
        <AnimatePresence initial={false} mode="popLayout" custom={searching}>
          {shown.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              ownerLabel={ownerLabel}
              instant={searching}
              reduce={reduce}
              variants={variants}
              registerButton={registerButton}
              onOpen={onOpen}
            />
          ))}
        </AnimatePresence>
      </ul>

      {searching && shown.length === 0 ? (
        <output className="block py-6 text-center text-sm text-muted-foreground">
          Ninguém encontrado para “{query.trim()}”.
        </output>
      ) : null}
    </section>
  )
}
