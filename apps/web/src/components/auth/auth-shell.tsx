import type { ReactNode } from "react"

/** The heading block: title and a one-line subtitle, centred. */
export function AuthHeading({
  title,
  description,
}: {
  title: ReactNode
  description?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <h1 className="text-2xl font-semibold text-balance sm:text-[1.75rem]">
        {title}
      </h1>
      {description ? (
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          {description}
        </p>
      ) : null}
    </div>
  )
}

/** An email inside a sentence: wraps as a whole, breaking only when it must. */
export function AuthEmail({ children }: { children: ReactNode }) {
  return (
    <strong className="inline-block max-w-full font-medium [overflow-wrap:anywhere] text-foreground">
      {children}
    </strong>
  )
}

/**
 * The frame of every auth page: one centred column on the plain background,
 * safe-area padding.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col overflow-x-clip bg-background px-6 pt-[max(env(safe-area-inset-top),1.5rem)] pb-[max(env(safe-area-inset-bottom),1rem)]">
      <div className="flex flex-1 items-center justify-center py-8">
        <div className="w-full max-w-[22rem]">{children}</div>
      </div>
    </main>
  )
}
