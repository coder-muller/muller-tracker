import { useId, type ComponentProps } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * The Müller Tracker mark, "Recorte": a solid card (the task) cut on the
 * diagonal by a line that stops two thirds of the way across. It is the
 * sibling of the Calendar's "Agora" (a circle cut by the now line): same
 * solid shape, same masked cut, same partial length.
 *
 * It takes the colour of the text around it, so it never reads as a second
 * accent beside the wordmark. The cut is a mask, so it stays a true gap
 * whatever sits behind the mark.
 *
 * `interactive` is for the mark inside a button or link: when an ancestor
 * `group/button` is hovered, the cut runs through the whole card and splits
 * it in two, the task closing (280ms in, 150ms back). Drawn small there, the
 * cut is thickened so it still reads at 18px.
 */
export function LogoMark({
  title,
  interactive = false,
  ...props
}: ComponentProps<"svg"> & { title?: string; interactive?: boolean }) {
  const id = useId()
  const cut = interactive
    ? { y: 32, height: 8, rx: 4 }
    : { y: 33.25, height: 5.5, rx: 2.75 }

  return (
    <svg
      viewBox="6 6 52 52"
      fill="currentColor"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <mask
        id={id}
        maskUnits="userSpaceOnUse"
        x="6"
        y="6"
        width="52"
        height="52"
      >
        <rect x="6" y="6" width="52" height="52" fill="#fff" />
        {/* The cut is drawn horizontal and turned, so it can scale along its own length. */}
        <g transform="rotate(-45 32 32)">
          <rect
            x="-18"
            width={interactive ? 100 : 60}
            fill="#000"
            {...cut}
            className={cn(
              interactive &&
                "origin-left scale-x-[0.6] transition-[scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] [transform-box:fill-box] group-hover/button:scale-x-100 group-hover/button:duration-[280ms] motion-reduce:transition-none motion-reduce:group-hover/button:scale-x-[0.6]"
            )}
          />
          {interactive && (
            // Reduced motion: the full cut cross-fades in instead of travelling.
            <rect
              x="-18"
              width="100"
              fill="#000"
              {...cut}
              className="hidden opacity-0 transition-opacity duration-150 ease-out group-hover/button:opacity-100 motion-reduce:block"
            />
          )}
        </g>
      </mask>
      <rect x="6" y="6" width="52" height="52" rx="15" mask={`url(#${id})`} />
    </svg>
  )
}
