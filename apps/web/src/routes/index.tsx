import { createFileRoute } from "@tanstack/react-router"
import { LazyMotion, m, MotionConfig } from "motion/react"

import { EASE_OUT_STRONG } from "@/lib/motion"
import { siteName } from "@/lib/site"

export const Route = createFileRoute("/")({ component: Home })

/** The animation features load after first paint, as their own chunk. */
const loadAnimationFeatures = () =>
  import("@/lib/motion-features").then((module) => module.default)

/** Placeholder home: the wordmark alone until the product has a first screen. */
function Home() {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadAnimationFeatures} strict>
        <main className="flex min-h-svh flex-col items-center justify-center gap-3 px-6 text-center">
          <m.h1
            className="font-display text-[2rem] leading-[1.15] font-semibold tracking-[-0.01em] text-balance sm:text-[2.5rem]"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.26, ease: EASE_OUT_STRONG }}
          >
            {siteName}
          </m.h1>
          <m.p
            className="text-sm text-pretty text-muted-foreground sm:text-base"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18, delay: 0.08, ease: EASE_OUT_STRONG }}
          >
            Estamos construindo o app. Volte em breve.
          </m.p>
        </main>
      </LazyMotion>
    </MotionConfig>
  )
}
