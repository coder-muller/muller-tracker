import { Skeleton } from "@workspace/ui/components/skeleton"

const ROWS = [
  { id: "a", sentence: "w-3/4", line: "w-1/3" },
  { id: "b", sentence: "w-3/5", line: "w-2/5" },
  { id: "c", sentence: "w-4/5", line: "w-1/4" },
  { id: "d", sentence: "w-2/3", line: "w-2/5" },
  { id: "e", sentence: "w-1/2", line: "w-1/3" },
  { id: "f", sentence: "w-4/5", line: "w-1/4" },
] as const

/**
 * The first page loading, with the real list's geometry: a day heading, then
 * a card of 64px rows (avatar, two lines, time), so nothing jumps when the
 * log lands.
 */
export function AuditSkeleton() {
  return (
    <output className="block" aria-busy="true">
      <span className="sr-only">Carregando a auditoria…</span>
      <div aria-hidden className="flex flex-col gap-2.5">
        <div className="flex h-5 items-center px-0.5">
          <Skeleton className="h-3.5 w-14" />
        </div>
        <ul className="m-0 list-none divide-y overflow-hidden rounded-xl border bg-card p-0">
          {ROWS.map(({ id, sentence, line }) => (
            <li
              key={id}
              className="flex h-16 items-center gap-3.5 px-4 sm:px-5"
            >
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className={`h-3.5 ${sentence}`} />
                <Skeleton className={`h-3 ${line}`} />
              </div>
              <Skeleton className="h-3 w-9 shrink-0" />
            </li>
          ))}
        </ul>
      </div>
    </output>
  )
}
