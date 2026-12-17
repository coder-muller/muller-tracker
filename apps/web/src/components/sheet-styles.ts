import { cn } from "@workspace/ui/lib/utils"

/**
 * The sheet primitive's own veil blurs what is behind it; here the sheet
 * stays sharp under a light veil that follows the sheet's timing.
 */
export const LIGHT_VEIL =
  "supports-backdrop-filter:backdrop-blur-none duration-300 ease-(--ease-drawer) data-ending-style:duration-200"

/**
 * Cards of one family: 12px in from the edges (more at
 * the right where a notch is), 18px radius. Callers add their own max width
 * (`data-[side=right]:sm:max-w-*`).
 */
export const DESKTOP_SHEET_BASE = cn(
  "[--sheet-inset:max(0.75rem,env(safe-area-inset-right))]",
  "data-[side=right]:inset-y-3 data-[side=right]:right-(--sheet-inset) data-[side=right]:h-auto data-[side=right]:w-[calc(100%-0.75rem-var(--sheet-inset))] data-[side=right]:border-0",
  "gap-0 overflow-hidden rounded-2xl bg-card p-0 text-card-foreground",
  "shadow-[0_24px_64px_-16px_oklch(0_0_0/0.3),0_0_0_1px_oklch(0_0_0/0.06)] dark:shadow-[0_24px_64px_-16px_oklch(0_0_0/0.6),0_0_0_1px_oklch(1_0_0/0.08)]",
  // In from the right edge, all the way: 300ms in, 200ms out. Under reduced
  // motion `--motion-scale` is 0: no travel, a plain fade instead.
  "duration-300 ease-(--ease-drawer) data-ending-style:duration-200",
  "data-ending-style:opacity-[var(--motion-scale,1)] data-starting-style:opacity-[var(--motion-scale,1)]",
  "data-[side=right]:data-ending-style:translate-x-[calc((100%+var(--sheet-inset)+0.75rem)*var(--motion-scale,1))] data-[side=right]:data-starting-style:translate-x-[calc((100%+var(--sheet-inset)+0.75rem)*var(--motion-scale,1))]"
)

/** Phone drawer card; callers add their own height token. */
export const PHONE_DRAWER_BASE =
  "bg-card data-[swipe-direction=down]:rounded-t-2xl"
