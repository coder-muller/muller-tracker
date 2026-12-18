import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react"

import { cn } from "@workspace/ui/lib/utils"

import { VIEWS, type ViewKey } from "@/lib/tasks/view"

/** The tabpanel the list sits in answers to these ids. */
export const VIEW_PANEL_ID = "trilho-panel"
export const viewTabId = (key: ViewKey) => `trilho-tab-${key}`

type Mark = { x: number; width: number }

/**
 * The views of the list as tabs under the pane title, each with how many tasks
 * it holds (hidden at zero). One 2px line marks the selected tab and slides to
 * the next with a transform, so a second click re-aims it mid-flight; a switch
 * made on the keyboard (1–5, arrows) jumps, since those are repeated all day.
 * On a phone the row scrolls sideways with its scrollbar hidden and the
 * selected tab is kept in view.
 */
export const ViewTabs = memo(function ViewTabs({
  value,
  counts,
  onChange,
}: {
  value: ViewKey | null
  counts: Record<ViewKey, number>
  onChange: (key: ViewKey) => void
}) {
  const scroller = useRef<HTMLDivElement | null>(null)
  const tabs = useRef(new Map<ViewKey, HTMLButtonElement>())
  const [mark, setMark] = useState<Mark | null>(null)
  const [fromKeyboard, setFromKeyboard] = useState(false)

  // Whichever device made the last move decides whether the line slides.
  useEffect(() => {
    const key = () => setFromKeyboard(true)
    const pointer = () => setFromKeyboard(false)
    window.addEventListener("keydown", key, true)
    window.addEventListener("pointerdown", pointer, true)
    return () => {
      window.removeEventListener("keydown", key, true)
      window.removeEventListener("pointerdown", pointer, true)
    }
  }, [])

  // The line follows the selected tab, and its width when counts change it.
  useLayoutEffect(() => {
    const measure = () => {
      const tab = value ? tabs.current.get(value) : undefined
      setMark((previous) => {
        if (!tab) return null
        const next = { x: tab.offsetLeft, width: tab.offsetWidth }
        return previous?.x === next.x && previous.width === next.width
          ? previous
          : next
      })
    }
    measure()
    const root = scroller.current
    if (!root || typeof ResizeObserver === "undefined") return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    for (const tab of tabs.current.values()) observer.observe(tab)
    return () => observer.disconnect()
  }, [value])

  // The first placement is not a journey: the line slides only from then on.
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!mark || settled) return undefined
    const id = requestAnimationFrame(() => setSettled(true))
    return () => cancelAnimationFrame(id)
  }, [mark, settled])

  // On a phone the selected tab may sit past the edge.
  useEffect(() => {
    const root = scroller.current
    const tab = value ? tabs.current.get(value) : undefined
    if (!root || !tab || root.scrollWidth <= root.clientWidth) return
    tab.scrollIntoView({ block: "nearest", inline: "center" })
  }, [value])

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const at = VIEWS.findIndex((view) => view.key === value)
    let next: number
    if (event.key === "ArrowRight") next = (at + 1) % VIEWS.length
    else if (event.key === "ArrowLeft")
      next = (Math.max(at, 0) + VIEWS.length - 1) % VIEWS.length
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = VIEWS.length - 1
    else return
    event.preventDefault()
    const target = VIEWS[next]
    if (!target) return
    onChange(target.key)
    tabs.current.get(target.key)?.focus()
  }

  return (
    <div className="shrink-0 border-b">
      <div
        ref={scroller}
        role="tablist"
        aria-label="Visões"
        className="relative flex h-10 [scrollbar-width:none] items-stretch gap-[18px] overflow-x-auto px-4 max-md:h-11 max-md:snap-x max-md:snap-proximity max-md:gap-5 max-md:[mask-image:linear-gradient(90deg,#000_calc(100%-16px),transparent)] [&::-webkit-scrollbar]:hidden"
      >
        {VIEWS.map((view, index) => {
          const selected = view.key === value
          const count = counts[view.key]
          return (
            <button
              key={view.key}
              ref={(node) => {
                if (node) tabs.current.set(view.key, node)
                else tabs.current.delete(view.key)
              }}
              id={viewTabId(view.key)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={VIEW_PANEL_ID}
              aria-keyshortcuts={String(index + 1)}
              tabIndex={selected || (value === null && index === 0) ? 0 : -1}
              onClick={() => onChange(view.key)}
              onKeyDown={onKeyDown}
              className={cn(
                "flex shrink-0 snap-center items-center gap-1.5 rounded-sm text-[13px] whitespace-nowrap outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 max-md:min-h-11",
                "transition-colors duration-100",
                selected
                  ? "font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {/* The medium weight is reserved, so selecting never nudges the neighbours. */}
              <span
                data-label={view.label}
                className="inline-grid after:invisible after:col-start-1 after:row-start-1 after:font-medium after:content-[attr(data-label)] [&>span]:col-start-1 [&>span]:row-start-1"
              >
                <span>{view.label}</span>
              </span>
              {count > 0 ? (
                <span className="font-normal text-muted-foreground/75 tabular-nums">
                  {count}
                </span>
              ) : null}
            </button>
          )
        })}
        <span
          aria-hidden
          style={{
            transform: mark
              ? `translateX(${mark.x}px) scaleX(${mark.width})`
              : undefined,
          }}
          className={cn(
            "pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-foreground will-change-transform",
            mark ? "opacity-100" : "opacity-0",
            fromKeyboard || !settled
              ? "transition-none"
              : "transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
          )}
        />
      </div>
    </div>
  )
})
