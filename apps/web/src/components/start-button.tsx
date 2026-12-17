import { IconArrowRight } from "@tabler/icons-react"
import { Link } from "@tanstack/react-router"

import { buttonVariants } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

/**
 * The landing's call to action: a link to /sign-in, which offers "Criar
 * conta" to newcomers. The arrow leans 2px forward on hover (fine pointers
 * only, so it never sticks after a tap). A plain `<a>` styled as a button (no
 * `role="button"`); `buttonVariants` supplies the `group/button` class the
 * arrow listens on, and the press scale is explicit because the base variant
 * only matches `:enabled:active`, which a link never gets.
 */
export function StartButton({ className }: { className?: string }) {
  return (
    <Link
      to="/sign-in"
      className={cn(
        buttonVariants({ size: "lg" }),
        "gap-1.5 pr-4 pl-5 active:scale-[0.96]",
        className
      )}
    >
      Começar agora
      <IconArrowRight
        aria-hidden
        stroke={2}
        className="size-4 transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover/button:translate-x-0.5"
      />
    </Link>
  )
}
