import { LogoAssemble } from "@/components/landing/logo-assemble"
import { StartButton } from "@/components/start-button"
import { siteName } from "@/lib/site"

/**
 * The guest home: the mark assembling itself, the name, and one way in.
 *
 * One entrance, seen once per visit, so it gets marketing timing:
 *   0ms     mark (lead) assembles over ~980ms (see logo-assemble.css)
 *   480ms   name (support) rises 10px over 520ms, while the halves settle
 *   600ms   CTA (support) rises 6px over 500ms, as the cut starts to heal
 * Under reduced motion the delays drop and everything only fades
 * (`--motion-scale` is 0). Nothing waits on the animation: the link works
 * from the first frame.
 */
export function LandingPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-background px-6 pt-[max(env(safe-area-inset-top),24px)] pb-[max(env(safe-area-inset-bottom),24px)]">
      <LogoAssemble title={siteName} className="size-16 sm:size-20" />
      <h1 className="mt-6 animate-[rise_520ms_var(--ease-out-strong)_480ms_backwards] text-center font-display text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.025em] text-balance [--rise:10px] motion-reduce:[animation-delay:0ms] sm:mt-7 sm:text-[3.5rem]">
        {siteName}
      </h1>
      <StartButton className="mt-9 min-h-11 animate-[rise_500ms_var(--ease-out-strong)_600ms_backwards] [--rise:6px] motion-reduce:[animation-delay:0ms] sm:mt-10 sm:min-h-10" />
    </main>
  )
}
