import { useId, type ComponentProps } from "react"

/**
 * The Müller Tracker mark assembling itself, "Montagem": a one-time entrance
 * for the landing hero (or a splash). The two halves of the card arrive from
 * opposite corners, sliding along the cut (you and the agent), meet, and the
 * cut heals back to its resting two thirds. It ends on exactly the static
 * mark, so it can sit wherever `LogoMark` would.
 *
 * Pure CSS animations (keyframes in `logo-assemble.css`), so it runs from the
 * first paint, before hydration, and never flashes the finished mark first.
 * To replay, remount it (change its `key`). Under reduced motion
 * (`--motion-scale: 0`) the halves only fade in and the cut does not move.
 *
 * Geometry is the Recorte mark: card 6,6,52,52 rx 15; the cut lies on the
 * line x + y = 69.66 (horizontal in a frame turned -45° about 32,32). The two
 * clip polygons split the card on that line and overlap by ~1 unit so no
 * seam shows where they meet.
 */
export function LogoAssemble({
  title,
  className,
  ...props
}: ComponentProps<"svg"> & { title?: string }) {
  const id = useId()
  const mask = `${id}-cut`
  const halfA = `${id}-a`
  const halfB = `${id}-b`

  const card = (
    <rect x="6" y="6" width="52" height="52" rx="15" mask={`url(#${mask})`} />
  )

  return (
    <svg
      viewBox="6 6 52 52"
      fill="currentColor"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      className={["overflow-visible", className].filter(Boolean).join(" ")}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        {/* Larger than the card, so the mask still covers a half mid-flight. */}
        <mask
          id={mask}
          maskUnits="userSpaceOnUse"
          x="-20"
          y="-20"
          width="104"
          height="104"
        >
          <rect x="-20" y="-20" width="104" height="104" fill="#fff" />
          <g transform="rotate(-45 32 32)">
            <rect
              x="-18"
              y="33.25"
              width="60"
              height="5.5"
              rx="2.75"
              fill="#000"
              className="origin-left animate-logo-heal [transform-box:fill-box]"
            />
          </g>
        </mask>
        <clipPath id={halfA}>
          <polygon points="-60,-60 130.2,-60 -60,130.2" />
        </clipPath>
        <clipPath id={halfB}>
          <polygon points="130,-60.9 130,130 -60.9,130" />
        </clipPath>
      </defs>
      <g className="animate-logo-half-a">
        <g clipPath={`url(#${halfA})`}>{card}</g>
      </g>
      <g className="animate-logo-half-b">
        <g clipPath={`url(#${halfB})`}>{card}</g>
      </g>
    </svg>
  )
}
