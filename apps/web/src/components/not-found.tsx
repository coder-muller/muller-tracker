import { Link, useLocation } from "@tanstack/react-router"

import { LogoMark } from "@/components/logo"
import { buttonVariants } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

const LEAD =
  "animate-entrance-lead [--rise:8px] motion-reduce:animate-entrance-reduced"
const SUPPORT =
  "animate-entrance-support [--rise:6px] motion-reduce:animate-entrance-reduced"

/**
 * Page for an address the router doesn't know. The server answers these with
 * a real 404 status; this is what the person sees.
 *
 * Entrance (once): the heading rises, the text and button follow 60ms later.
 * Reduced motion keeps only the fades.
 */
export function NotFound() {
  const { pathname } = useLocation()

  return (
    <main className="flex min-h-svh flex-col items-center justify-center pt-[max(3rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(3rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))] text-center">
      <LogoMark className={cn("mb-8 size-9 text-foreground", LEAD)} />
      <h1
        className={cn(
          "font-display text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.01em] text-balance sm:text-[2rem]",
          LEAD
        )}
      >
        Página não encontrada
      </h1>
      <div className={cn("flex flex-col items-center", SUPPORT)}>
        <p className="mt-3 max-w-[40ch] text-[15px] text-pretty text-muted-foreground">
          O endereço{" "}
          <span
            title={pathname}
            className="inline-block max-w-[22ch] truncate align-bottom font-mono text-[13px] text-foreground"
          >
            {pathname}
          </span>{" "}
          não existe ou foi movido.
        </p>
        <Link
          to="/"
          className={cn(
            buttonVariants({ size: "lg" }),
            "mt-8 h-11 rounded-lg px-5 transition-transform duration-150 ease-[var(--ease-out-strong)] active:scale-[0.97]"
          )}
        >
          Voltar ao início
        </Link>
      </div>
    </main>
  )
}
