import { useEffect, useRef, useState } from "react"
import { IconCheck, IconChevronRight, IconCopy } from "@tabler/icons-react"
import { AnimatePresence, m, useReducedMotion } from "motion/react"
import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { useAuditSnapshot } from "@/lib/audit/queries"
import { EASE_OUT_STRONG } from "@/lib/motion"
import { toast } from "@/lib/toast"

function JsonBlock({
  label,
  value,
}: {
  label: string
  value: Record<string, unknown>
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const json = JSON.stringify(value, null, 2)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error("Não foi possível copiar.")
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">{label}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
          onClick={copy}
          aria-label={`Copiar dados (${label.toLowerCase()})`}
        >
          {copied ? (
            <IconCheck className="size-3.5" />
          ) : (
            <IconCopy className="size-3.5" />
          )}
          {copied ? "Copiado" : "Copiar"}
        </Button>
      </div>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copiado" : ""}
      </span>
      <pre
        // A scrollable region must be keyboard-reachable.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="region"
        aria-label={`Dados ${label.toLowerCase()}`}
        className="m-0 max-h-72 overflow-auto rounded-md bg-background/60 p-2.5 font-mono text-xs leading-4.5 break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {json}
      </pre>
    </div>
  )
}

function Body({ entryId }: { entryId: string }) {
  const { data, isPending, isError } = useAuditSnapshot(entryId, true)

  if (isPending && !isError) {
    return (
      <div className="flex flex-col gap-1.5" aria-busy>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  }

  if (isError || !data) {
    return (
      <p className="m-0 text-muted-foreground">
        Não foi possível carregar os dados.
      </p>
    )
  }

  if (!data.before && !data.after) {
    return <p className="m-0 text-muted-foreground">Sem dados registrados.</p>
  }

  return (
    <div className="flex flex-col gap-3">
      {data.before ? <JsonBlock label="Antes" value={data.before} /> : null}
      {data.after ? <JsonBlock label="Depois" value={data.after} /> : null}
    </div>
  )
}

/** The raw data of an entry, folded away until asked for. */
export function AuditData({ entryId }: { entryId: string }) {
  const [open, setOpen] = useState(false)
  const reduce = useReducedMotion() ?? false
  const panelId = `audit-data-${entryId}`

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="-ml-1 flex w-fit items-center gap-1 rounded-sm px-1 text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <IconChevronRight
          aria-hidden
          className={`size-3.5 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
        />
        Dados
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <m.div
            key="data"
            id={panelId}
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { height: "auto", opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{
              duration: reduce ? 0.1 : 0.2,
              ease: EASE_OUT_STRONG,
            }}
            className="overflow-hidden"
          >
            <Body entryId={entryId} />
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
