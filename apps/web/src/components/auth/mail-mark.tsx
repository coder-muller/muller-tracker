import { cn } from "@workspace/ui/lib/utils"

/**
 * The "check your email" illustration: an open envelope with the letter
 * peeking out. Flat fills from the card and border tokens, so it holds in
 * light and dark.
 */
export function MailMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 72 66"
      fill="none"
      strokeWidth={1.25}
      strokeLinejoin="round"
      aria-hidden
      // The shadow lifts the card-on-page fills, which alone read as almost blank.
      className={cn("h-14 w-auto drop-shadow-sm", className)}
    >
      {/* Back flap, open. */}
      <path d="M9 29 36 7l27 22Z" className="fill-muted stroke-border" />
      {/* The letter. */}
      <rect
        x="16"
        y="13"
        width="40"
        height="32"
        rx="4.5"
        className="fill-card stroke-border"
      />
      <path
        d="M23 22h26M23 28.5h16"
        strokeWidth={2}
        strokeLinecap="round"
        className="stroke-border"
      />
      {/* Pocket. */}
      <rect
        x="6"
        y="29"
        width="60"
        height="33"
        rx="10"
        className="fill-card stroke-border"
      />
      {/* The pocket's fold. */}
      <path
        d="m14 38 22 14 22-14"
        strokeWidth={1.5}
        strokeLinecap="round"
        className="stroke-border"
      />
      {/* The Agora mark embossed in the fold: the day, cut by the now line. */}
      <circle cx="36" cy="42" r="4.5" className="fill-muted-foreground/35" />
      <rect
        x="31"
        y="42.7"
        width="7"
        height="0.8"
        rx="0.4"
        className="fill-card"
      />
    </svg>
  )
}
