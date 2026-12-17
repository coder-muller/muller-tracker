import { useEffect, useState } from "react"
import type { FocusEvent, PointerEvent } from "react"
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from "motion/react"
import type { Variants } from "motion/react"
import { IconFingerprint, IconX } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { AddPasskeyDialog } from "@/components/account/add-passkey-dialog"
import {
  hasPlatformAuthenticator,
  supportsPasskeys,
  usePasskeys,
} from "@/lib/auth/passkeys"
import { useSessionUser } from "@/lib/auth/use-session-user"
import { EASE_OUT_STRONG } from "@/lib/motion"

const dismissedKey = (userId: string) =>
  `muller-tracker:passkey-nudge-dismissed:${userId}`
const snoozedKey = (userId: string) =>
  `muller-tracker:passkey-nudge-snoozed:${userId}`

/** Set in storage, or storage is unavailable (then the nudge is not worth the risk). */
function readFlag(storage: () => Storage, key: string): boolean {
  try {
    return storage().getItem(key) !== null
  } catch {
    return true
  }
}

function writeFlag(storage: () => Storage, key: string) {
  try {
    storage().setItem(key, "1")
  } catch {
    // Only this page remembers it.
  }
}

const local = () => window.localStorage
const session = () => window.sessionStorage

/**
 * A quiet offer to create the first passkey, for people whose device can
 * make one. It goes away for good when dismissed or when a passkey exists.
 * Left alone, its time bar runs out and it steps aside until the next
 * session. The dialog lives outside the card, so the card leaving (a passkey
 * now exists) never cuts the flow short.
 */
export function PasskeyNudge() {
  const user = useSessionUser()

  if (!user || !supportsPasskeys()) return null

  return <Nudge key={user.id} userId={user.id} />
}

/**
 * One entrance, the card carries its content. Exits are shorter and go back
 * the way the card came. Reduced motion keeps only the fade.
 */
function cardVariants(reduce: boolean): Variants {
  return {
    hidden: {
      opacity: 0,
      y: reduce ? 0 : 12,
      filter: reduce ? "blur(0px)" : "blur(4px)",
    },
    shown: {
      opacity: 1,
      y: 0,
      filter: "blur(0px)",
      // A resting filter keeps a stacking context and can soften the text.
      transitionEnd: { filter: "none" },
      transition: { duration: 0.3, delay: 0.4, ease: EASE_OUT_STRONG },
    },
    gone: {
      opacity: 0,
      y: reduce ? 0 : 8,
      filter: reduce ? "blur(0px)" : "blur(4px)",
      transition: { duration: 0.16, ease: EASE_OUT_STRONG },
    },
  }
}

function Nudge({ userId }: { userId: string }) {
  const reduce = useReducedMotion() ?? false
  const passkeys = usePasskeys()
  const [dismissed, setDismissed] = useState(() =>
    readFlag(local, dismissedKey(userId))
  )
  const [snoozed, setSnoozed] = useState(() =>
    readFlag(session, snoozedKey(userId))
  )
  const [capable, setCapable] = useState(false)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    let current = true
    void hasPlatformAuthenticator().then((available) => {
      if (current) setCapable(available)
    })
    return () => {
      current = false
    }
  }, [])

  // Having a passkey ends the offer for good (also if it is removed later).
  const hasPasskey = passkeys.isSuccess && passkeys.data.length > 0
  const [created, setCreated] = useState(false)
  if (hasPasskey && !created) setCreated(true)
  useEffect(() => {
    if (hasPasskey) writeFlag(local, dismissedKey(userId))
  }, [hasPasskey, userId])

  const visible =
    capable &&
    !dismissed &&
    !snoozed &&
    !created &&
    passkeys.isSuccess &&
    passkeys.data.length === 0

  function dismiss() {
    writeFlag(local, dismissedKey(userId))
    setDismissed(true)
  }

  function snooze() {
    writeFlag(session, snoozedKey(userId))
    setSnoozed(true)
  }

  if (!capable) return null

  return (
    <>
      <LazyMotion features={domAnimation} strict>
        <AnimatePresence>
          {visible ? (
            <Card
              key="card"
              reduce={reduce}
              held={adding}
              onCreate={() => setAdding(true)}
              onDismiss={dismiss}
              onTimeUp={snooze}
            />
          ) : null}
        </AnimatePresence>
      </LazyMotion>
      <AddPasskeyDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}

/** True while the page is in a background tab or a minimised window. */
function usePageHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden)
  useEffect(() => {
    const sync = () => setHidden(document.hidden)
    document.addEventListener("visibilitychange", sync)
    return () => document.removeEventListener("visibilitychange", sync)
  }, [])
  return hidden
}

function Card({
  reduce,
  held,
  onCreate,
  onDismiss,
  onTimeUp,
}: {
  reduce: boolean
  /** Something outside the card needs the person's attention (the dialog). */
  held: boolean
  onCreate: () => void
  onDismiss: () => void
  onTimeUp: () => void
}) {
  // The time bar waits for the card to land, then runs only while nobody is
  // looking at it: a mouse over it, focus inside it, a finger on it, the
  // dialog open, or the tab in the background all hold it where it is.
  const [settled, setSettled] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [pressed, setPressed] = useState(false)
  const pageHidden = usePageHidden()
  const holding = hovered || focused || pressed || held
  const running = settled && !holding && !pageHidden

  // Only keyboard focus holds it. A click, or the dialog handing focus back to
  // its button on close, would otherwise hold it until the next click away.
  function onFocus(event: FocusEvent<HTMLElement>) {
    setFocused(event.target.matches(":focus-visible"))
  }

  function onBlur(event: FocusEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
  }

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") setPressed(true)
  }

  return (
    <m.aside
      aria-label="Passkey"
      variants={cardVariants(reduce)}
      initial="hidden"
      animate="shown"
      exit="gone"
      onAnimationComplete={(definition) => {
        if (definition === "shown") setSettled(true)
      }}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true)
      }}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={onPointerDown}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onFocus={onFocus}
      onBlur={onBlur}
      // Phone: bottom-left, the right side stays free for a future add button.
      // Desktop: bottom-right.
      // Toasts (also bottom-right) draw above the card. The transparent
      // border keeps an edge in forced-colors mode, which drops shadows.
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-30 w-[min(20rem,calc(100vw-6.5rem))] overflow-hidden rounded-xl border border-transparent bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 md:right-4 md:bottom-4 md:left-auto md:w-80"
    >
      <div className="flex gap-3 p-4">
        <span
          aria-hidden
          className="hidden size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground sm:flex"
        >
          <IconFingerprint className="size-[18px]" stroke={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="pr-8 text-sm/5 font-medium">Entre mais rápido</p>
          <p className="mt-0.5 pr-2 text-[13px]/5 text-pretty text-muted-foreground">
            Use Touch ID, Face ID ou o bloqueio de tela em vez da senha.
          </p>
          <Button
            type="button"
            size="sm"
            className="mt-3 h-8 rounded-lg px-3 max-sm:h-11"
            onClick={onCreate}
          >
            Criar passkey
          </Button>
        </div>
      </div>
      <button
        type="button"
        aria-label="Dispensar"
        onClick={onDismiss}
        className="absolute top-1.5 right-1.5 flex size-9 touch-manipulation items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:top-1 max-sm:right-1 max-sm:size-11 [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:text-foreground"
      >
        <IconX aria-hidden className="size-4" />
      </button>
      {/* The time left. It darkens while held, so the pause reads as one. */}
      <span
        aria-hidden
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) onTimeUp()
        }}
        style={{ animationPlayState: running ? "running" : "paused" }}
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left animate-drain bg-foreground transition-opacity duration-150 ease-out",
          holding ? "opacity-40" : "opacity-20"
        )}
      />
    </m.aside>
  )
}
