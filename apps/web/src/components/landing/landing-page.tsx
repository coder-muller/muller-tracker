import { Link } from "@tanstack/react-router"

import { Button } from "@workspace/ui/components/button"

import { LogoAssemble } from "@/components/landing/logo-assemble"
import { siteName } from "@/lib/site"

/**
 * The guest home: the mark assembling itself and the name, nothing else.
 *
 * One entrance, seen once per visit, so it gets marketing timing:
 *   0ms     mark (lead) assembles over ~980ms (see logo-assemble.css)
 *   480ms   name (support) rises 10px over 520ms, while the halves settle
 *   640ms   "Entrar" (decoration) fades in place over 300ms
 * Under reduced motion the delays drop and everything only fades
 * (`--motion-scale` is 0). Nothing waits on the animation: "Entrar" is a
 * link from the first frame.
 */
export function LandingPage() {
  return (
    <div className="relative flex min-h-svh flex-col bg-background">
      <header className="absolute inset-x-0 top-0 flex justify-end px-[max(env(safe-area-inset-right),16px)] pt-[max(env(safe-area-inset-top),16px)] sm:px-6 sm:pt-5">
        <Button
          variant="ghost"
          nativeButton={false}
          render={<Link to="/sign-in" />}
          className="animate-[quiet-fade_300ms_var(--ease-out-strong)_640ms_backwards] px-3 text-muted-foreground hover:text-foreground motion-reduce:[animation-delay:0ms]"
        >
          Entrar
        </Button>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-6 pb-[max(env(safe-area-inset-bottom),24px)]">
        <LogoAssemble title={siteName} className="size-16 sm:size-20" />
        <h1 className="mt-6 animate-[rise_520ms_var(--ease-out-strong)_480ms_backwards] text-center font-display text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.025em] text-balance [--rise:10px] motion-reduce:[animation-delay:0ms] sm:mt-7 sm:text-[3.5rem]">
          {siteName}
        </h1>
      </main>
    </div>
  )
}
