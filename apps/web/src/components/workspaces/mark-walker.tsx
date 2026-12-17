import { useId, type ReactNode } from "react"
import {
  IconArrowsShuffle,
  IconChevronLeft,
  IconChevronRight,
  IconUpload,
  IconX,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import {
  CropDialog,
  lookLogo,
  type WorkspaceLook,
} from "@/components/workspaces/mark-picker"
import type { LogoEditor } from "@/components/workspaces/use-logo-editor"
import {
  PALETTE_KEYS,
  PALETTE_SWATCHES,
  PALETTES,
  randomMark,
  SHAPE_KEYS,
  SHAPES,
  WorkspaceMark,
} from "@/components/workspaces/workspace-mark"

const ARROW =
  "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 ease-(--ease-out-strong) hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-90 disabled:pointer-events-none disabled:opacity-50"

/**
 * The mark of a new workspace, walked instead of scanned: a large tile with an
 * arrow on each side that steps through the shapes (left and right arrow keys
 * too), the 10 colours in one row, then "Sortear" and the picture. Choosing a
 * shape or a colour goes back to the mark; the picture is kept for "Enviar".
 */
export function MarkWalker({
  look,
  onLookChange,
  name,
  logoEditor,
  size = "lg",
  disabled = false,
  children,
}: {
  look: WorkspaceLook
  onLookChange: (look: WorkspaceLook) => void
  /** For the "Inicial" shape, while it is being typed. */
  name: string
  logoEditor: LogoEditor
  /** The tile's edge: 96px, or 80px for a dialog. */
  size?: "lg" | "md"
  disabled?: boolean
  children?: ReactNode
}) {
  const id = useId()
  const { editor, picker } = logoEditor
  const logo = lookLogo(look, editor)
  const index = SHAPE_KEYS.indexOf(look.mark.shape)
  const busy = editor.phase === "loading" || editor.phase === "uploading"
  const locked = disabled || busy

  function step(delta: number) {
    const next =
      SHAPE_KEYS[(index + delta + SHAPE_KEYS.length) % SHAPE_KEYS.length]
    if (next) {
      onLookChange({ mark: { ...look.mark, shape: next }, useLogo: false })
    }
  }

  const key = logo ? "logo" : `${look.mark.shape}-${look.mark.palette}`

  return (
    <div className="flex flex-col items-center gap-4">
      <input {...picker.inputProps} />
      {/* The group takes the arrow keys, like a slider. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      <fieldset
        aria-label={`Marca: ${logo ? "imagem própria" : SHAPES[look.mark.shape]}`}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || locked) return
          if (event.key === "ArrowRight") {
            event.preventDefault()
            step(1)
          } else if (event.key === "ArrowLeft") {
            event.preventDefault()
            step(-1)
          }
        }}
        className="m-0 flex min-w-0 items-center gap-4 rounded-2xl border-0 p-0 outline-none focus-visible:ring-3 focus-visible:ring-ring/30 max-sm:gap-3"
      >
        <button
          type="button"
          aria-label="Forma anterior"
          disabled={locked}
          onClick={() => step(-1)}
          className={ARROW}
        >
          <IconChevronLeft aria-hidden className="size-5" />
        </button>
        <span
          key={key}
          className={cn(
            "relative grid animate-pop-in place-items-center overflow-hidden border bg-card shadow-sm",
            size === "lg"
              ? "size-24 rounded-[24px] p-4"
              : "size-20 rounded-[20px] p-3.5"
          )}
        >
          {logo ? (
            <img
              src={logo}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 size-full object-cover"
            />
          ) : (
            <WorkspaceMark
              mark={look.mark}
              name={name || "Workspace"}
              className="size-full"
            />
          )}
        </span>
        <button
          type="button"
          aria-label="Próxima forma"
          disabled={locked}
          onClick={() => step(1)}
          className={ARROW}
        >
          <IconChevronRight aria-hidden className="size-5" />
        </button>
      </fieldset>

      <span
        aria-live="polite"
        className="h-4 text-[13px] text-muted-foreground tabular-nums"
      >
        {logo
          ? "Imagem própria"
          : `${SHAPES[look.mark.shape]} · ${index + 1} de ${SHAPE_KEYS.length}`}
      </span>

      <fieldset
        disabled={locked}
        className="-my-2 grid w-full max-w-[22rem] grid-cols-10 border-0 p-0"
      >
        <legend className="sr-only">Cor</legend>
        {PALETTE_KEYS.map((palette) => (
          <label
            key={palette}
            title={PALETTES[palette].label}
            className="group/swatch grid h-11 w-full cursor-pointer place-items-center"
          >
            <input
              type="radio"
              name={`${id}-cor`}
              value={palette}
              checked={!logo && look.mark.palette === palette}
              onChange={() =>
                onLookChange({
                  mark: { ...look.mark, palette },
                  useLogo: false,
                })
              }
              aria-label={PALETTES[palette].label}
              className="peer sr-only"
            />
            <span
              className="size-5 rounded-full shadow-[inset_0_0_0_1px_oklch(0_0_0/0.08)] ring-offset-2 ring-offset-background transition-[box-shadow,scale] duration-150 ease-(--ease-out-strong) group-active/swatch:scale-90 peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 dark:shadow-[inset_0_0_0_1px_oklch(1_0_0/0.1)]"
              style={{ background: PALETTE_SWATCHES[palette] }}
            />
          </label>
        ))}
      </fieldset>

      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={locked}
          onClick={() => onLookChange({ mark: randomMark(), useLogo: false })}
          className="text-muted-foreground max-sm:h-11"
        >
          <IconArrowsShuffle aria-hidden className="size-4" />
          Sortear
        </Button>
        <span aria-hidden className="h-4 w-px bg-border" />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={locked}
          onClick={() =>
            logo ? onLookChange({ ...look, useLogo: false }) : picker.open()
          }
          className="text-muted-foreground max-sm:h-11"
        >
          {logo ? (
            <IconX aria-hidden className="size-4" />
          ) : (
            <IconUpload aria-hidden className="size-4" />
          )}
          {logo ? "Remover imagem" : "Enviar imagem"}
        </Button>
      </div>
      {children}
      <CropDialog editor={editor} quiet />
    </div>
  )
}
