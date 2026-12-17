import { IconSearch } from "@tabler/icons-react"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"

/**
 * The search's future place, held now so the header does not reshuffle when
 * it arrives. It says it is coming instead of pretending to work. Hidden on
 * phones, where the hover tooltip that explains it never shows.
 */
export function SearchPlaceholder() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-disabled
            aria-label="Pesquisar, em breve"
            className="flex h-8 w-full max-w-[260px] cursor-default items-center gap-2 rounded-lg bg-muted/50 px-2.5 text-[13px] text-muted-foreground/70 outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:hidden"
          />
        }
      >
        <IconSearch aria-hidden className="size-4 shrink-0" stroke={1.75} />
        <span className="min-w-0 flex-1 truncate text-left">Pesquisar</span>
        <span className="shrink-0 rounded-md border px-1.5 py-px text-[11px]">
          Em breve
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">A busca chega em breve</TooltipContent>
    </Tooltip>
  )
}
