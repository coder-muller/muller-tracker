import { memo, type ComponentProps } from "react"
import { m } from "motion/react"
import { IconChevronRight } from "@tabler/icons-react"

import { MemberAvatar } from "@/components/workspaces/member-avatar"
import { useProjects } from "@/lib/tasks/queries"
import {
  accessSummary,
  presetKeyOf,
  projectsSummary,
} from "@/lib/workspaces/member-access"
import type { WorkspaceMember } from "@/lib/workspaces/types"

import { OwnerBadge, YouBadge } from "./member-parts"
import { LAYOUT_TRANSITION } from "./row-motion"

const ROW_LAYOUT =
  "flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left sm:px-5 md:gap-3.5"

/**
 * One person. Name and e-mail lead; on the trailing side the owner's badge or
 * what the access reads as. A row whose access the viewer cannot read is not
 * a button: there is nothing to open.
 */
export const MemberRow = memo(function MemberRow({
  member,
  ownerLabel,
  instant,
  reduce,
  variants,
  registerButton,
  onOpen,
}: {
  member: WorkspaceMember
  ownerLabel: string
  /** The list is being filtered: rows come and go without a transition. */
  instant: boolean
  reduce: boolean
  variants: ComponentProps<typeof m.li>["variants"]
  registerButton: (id: string, node: HTMLButtonElement | null) => void
  onOpen: (id: string) => void
}) {
  const summary = member.access ? accessSummary(member.access) : null
  const openable = member.isOwner || member.access !== null
  const total = useProjects().data?.length ?? null
  // "Acesso total" and the owner always see every project: nothing to say.
  const projectLine =
    member.projects &&
    !member.isOwner &&
    member.access &&
    presetKeyOf(member.access) !== "full"
      ? projectsSummary(member.projects, total)
      : null

  const content = (
    <>
      <MemberAvatar name={member.name} image={member.image} />
      <span className="flex min-w-0 flex-1 basis-40 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{member.name}</span>
          {member.isMe ? <YouBadge /> : null}
        </span>
        <span className="truncate text-[13px] text-muted-foreground">
          {member.email}
        </span>
      </span>
      <span className="flex max-w-28 shrink-0 justify-end sm:max-w-56">
        {member.isOwner ? (
          <OwnerBadge label={ownerLabel} />
        ) : summary ? (
          <span
            title={summary}
            className="text-right text-[13px] leading-snug text-pretty break-words text-muted-foreground"
          >
            {/* A phone has room for the level only; the panel has the rest. */}
            <span className="md:hidden">{summary.split(" · ")[0]}</span>
            <span className="line-clamp-2 max-md:hidden">{summary}</span>
            {projectLine ? (
              <span className="block text-xs text-muted-foreground/80">
                {projectLine}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      {/* Keeps the trailing edge of every row on one line. */}
      {openable ? (
        <IconChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground/60"
        />
      ) : (
        <span aria-hidden className="size-4 shrink-0" />
      )}
    </>
  )

  return (
    <m.li
      layout={reduce || instant ? false : "position"}
      transition={LAYOUT_TRANSITION}
      variants={variants}
      initial={false}
      animate="show"
      exit="exit"
      className="bg-card"
    >
      {openable ? (
        <button
          ref={(node) => registerButton(member.id, node)}
          type="button"
          onClick={() => onOpen(member.id)}
          aria-haspopup="dialog"
          className={`${ROW_LAYOUT} cursor-pointer transition-colors duration-150 outline-none [-webkit-tap-highlight-color:transparent] hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted/70`}
        >
          {content}
        </button>
      ) : (
        <div className={ROW_LAYOUT}>{content}</div>
      )}
    </m.li>
  )
})
