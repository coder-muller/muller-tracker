import { findMatch } from "@/lib/tasks/query"

/**
 * Text with the stretch a search matched marked in soft yellow. `code` reads
 * the text as a task code, so "tra 5" marks all of "TRA-5". Without a query,
 * or a match, it is just the text.
 */
export function Highlight({
  text,
  query,
  code = false,
}: {
  text: string
  query: string
  code?: boolean
}) {
  const range = query ? findMatch(text, query, code) : null
  if (!range) return text
  const [start, end] = range
  return (
    <>
      {text.slice(0, start)}
      <mark className="-mx-px rounded-[3px] bg-mark px-px text-inherit">
        {text.slice(start, end)}
      </mark>
      {text.slice(end)}
    </>
  )
}
