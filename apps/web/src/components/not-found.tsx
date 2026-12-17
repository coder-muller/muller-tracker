import { useEffect, useRef, useState } from "react"
import { Link, useLocation } from "@tanstack/react-router"
import { IconCheck, IconCircleDashed, IconLink } from "@tabler/icons-react"

import { LogoMark } from "@/components/logo"
import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"

/**
 * When each history line starts rising, in ms. The card is the lead and is
 * already there; the lines follow in reading order with shrinking gaps
 * (120, 100, 90, 80), like an agent logging as it goes.
 */
const LINE_START = [140, 260, 360, 450, 530] as const
/** The last line has landed and the agent is done: loading stops, the chip settles. */
const SETTLED_AT = 1200
const LAST_LINE = LINE_START.length - 1

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * Where the history is. `active` is the line being written (-1 before the
 * first one); `settled` ends it. Under reduced motion it starts settled, so
 * everything shows at once.
 */
function useAgentRun() {
  const [run, setRun] = useState(() => ({
    active: reducedMotion() ? LAST_LINE : -1,
    settled: reducedMotion(),
  }))

  useEffect(() => {
    if (reducedMotion()) return undefined
    const timers = [
      ...LINE_START.map((at, active) =>
        window.setTimeout(() => setRun({ active, settled: false }), at)
      ),
      window.setTimeout(
        () => setRun({ active: LAST_LINE, settled: true }),
        SETTLED_AT
      ),
    ]
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [])

  return run
}

/** The requested path in mono: truncated when long, whole in a tooltip. */
function PathText({ path, className }: { path: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <code
            className={cn(
              "inline-block max-w-full truncate align-bottom font-mono text-[13px] text-foreground",
              className
            )}
          />
        }
      >
        {path}
      </TooltipTrigger>
      <TooltipContent className="max-w-[min(20rem,calc(100vw-2rem))] font-mono break-all">
        {path}
      </TooltipContent>
    </Tooltip>
  )
}

function Line({
  index,
  active,
  settled,
  children,
}: {
  index: number
  active: boolean
  settled: boolean
  children: React.ReactNode
}) {
  return (
    <li
      style={{ animationDelay: `${LINE_START[index]}ms` }}
      className="relative flex animate-rise items-start gap-3 text-sm leading-6 [--rise:6px] not-last:pb-3 not-last:before:absolute not-last:before:top-6 not-last:before:bottom-0 not-last:before:left-3 not-last:before:w-px not-last:before:-translate-x-1/2 not-last:before:bg-border motion-reduce:animate-none"
    >
      <span className="relative z-10 grid size-6 shrink-0 place-items-center rounded-full border bg-card text-foreground">
        <LogoMark className="size-3.5" loading={active && !settled} />
      </span>
      <div className="min-w-0 flex-1 text-muted-foreground">{children}</div>
    </li>
  )
}

/**
 * Page for an address the router doesn't know. It is also baked into the
 * static 404 (dist/_pages/404.html, served with a real 404 status), so it must
 * not depend on the session or on any provider.
 *
 * The 404 is a task that could not be found: a card like a task detail, with
 * a history that plays like an agent working.
 *
 * Choreography (about 1.2s, a rare page): the card is the lead and appears at
 * once (160ms fade from 0.98); the history lines rise 6px in reading order
 * with shrinking gaps; the line in progress sweeps its mark; at 1.2s the
 * sweep stops and the status chip settles on "Perdida". The actions are part
 * of the first frame and never wait. Reduced motion shows the end state
 * immediately, with no movement.
 */
export function NotFound() {
  const { pathname } = useLocation()
  const { active, settled } = useAgentRun()
  const [copied, setCopied] = useState<"done" | "failed" | null>(null)
  const resetTimer = useRef<number>(undefined)

  useEffect(() => () => window.clearTimeout(resetTimer.current), [])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied("done")
    } catch {
      setCopied("failed")
    }
    window.clearTimeout(resetTimer.current)
    resetTimer.current = window.setTimeout(() => setCopied(null), 2000)
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 pt-[max(3rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(3rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))]">
      <article className="w-full max-w-md animate-card-in rounded-xl border bg-card p-5 text-card-foreground shadow-xs motion-reduce:animate-none sm:p-6">
        <span className="inline-flex h-6 items-center rounded-md border bg-muted px-2 font-mono text-xs text-muted-foreground">
          TRK-404
        </span>
        <h1 className="mt-3 font-display text-[1.5rem] leading-[1.15] font-semibold tracking-[-0.01em] text-balance sm:text-[1.75rem]">
          Esta página não existe
        </h1>

        <div className="mt-3 flex min-w-0 items-center gap-3">
          <Badge
            variant="outline"
            aria-live="polite"
            className="h-6 shrink-0 gap-1.5 px-2.5 text-[13px]"
          >
            <IconCircleDashed
              aria-hidden
              className={cn(
                "text-muted-foreground",
                !settled &&
                  "animate-spin [animation-duration:2.4s] motion-reduce:animate-none"
              )}
            />
            <span
              key={settled ? "lost" : "searching"}
              className="animate-quiet-fade motion-reduce:animate-none"
            >
              {settled ? "Perdida" : "Buscando"}
            </span>
          </Badge>
          <PathText path={pathname} className="min-w-0 flex-1" />
        </div>

        <ol aria-label="Histórico" className="mt-5 flex flex-col border-t pt-5">
          <Line index={0} active={active === 0} settled={settled}>
            <span className="font-medium text-foreground">Um agente</span> pegou
            a tarefa
          </Line>
          <Line index={1} active={active === 1} settled={settled}>
            procurou <PathText path={pathname} className="max-w-[18ch]" />
          </Line>
          <Line index={2} active={active === 2} settled={settled}>
            verificou os projetos e as configurações
          </Line>
          <Line index={3} active={active === 3} settled={settled}>
            não encontrou nada
          </Line>
          <Line index={4} active={active === 4} settled={settled}>
            devolveu:{" "}
            <em className="text-foreground">
              Talvez o link esteja quebrado ou a página tenha mudado de lugar.
            </em>
          </Line>
        </ol>
      </article>

      <div className="flex animate-card-in flex-wrap items-center justify-center gap-2 motion-reduce:animate-none">
        <Link
          to="/"
          className={cn(buttonVariants({ size: "lg" }), "h-11 rounded-lg px-5")}
        >
          Voltar ao início
        </Link>
        <Button
          variant="ghost"
          size="lg"
          onClick={copyLink}
          className="h-11 min-w-36 rounded-lg px-4 text-muted-foreground hover:text-foreground"
        >
          {copied === "done" ? (
            <IconCheck aria-hidden />
          ) : (
            <IconLink aria-hidden />
          )}
          <span aria-live="polite">
            {copied === "done"
              ? "Link copiado"
              : copied === "failed"
                ? "Não copiou"
                : "Copiar link"}
          </span>
        </Button>
      </div>
    </main>
  )
}
