import {
  memo,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type PointerEvent,
} from "react"
import { IconDice5, IconUpload } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import { CropStage, ZoomControl } from "@/components/images/crop-stage"
import { useFileDrop } from "@/components/images/use-file-input"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import {
  PALETTE_KEYS,
  PALETTE_SWATCHES,
  PALETTES,
  randomMark,
  SHAPE_KEYS,
  SHAPES,
  WorkspaceMark,
  type Mark,
} from "@/components/workspaces/workspace-mark"
import type { LogoEditor } from "@/components/workspaces/use-logo-editor"

/**
 * What a workspace looks like: its drawn mark, and whether its uploaded logo
 * (when there is one) is what shows instead. The upload is kept while a shape
 * is chosen, so the tile can bring it back.
 */
export type WorkspaceLook = { mark: Mark; useLogo: boolean }

/** A fresh look for a workspace that does not exist yet: a random mark. */
export function randomLook(): WorkspaceLook {
  return { mark: randomMark(), useLogo: false }
}

/** The picture the look shows, or null when the mark does. */
export function lookLogo(look: WorkspaceLook, editor: LogoEditor["editor"]) {
  return look.useLogo || editor.phase === "uploading" ? editor.shown : null
}

/**
 * Two native radio groups, shapes then colours, in 5 columns each so a swatch
 * sits under every tile. The last shape slot is "Enviar logo": it opens the
 * file picker and the crop, and once a picture is in, it shows the picture
 * and is chosen like a shape. Each group is one Tab stop, arrows to move; the
 * chosen name, or the hovered one, sits in the legend.
 *
 * The tiles are memoised on primitive props and carry no handlers: the
 * fieldset listens for the radios' change and for the pointer (delegation),
 * and the hovered name lives in the legend alone, so hovering re-renders one
 * line of text, not the fifteen drawings.
 */

/** The name under the pointer, read by one legend and written by its group. */
function createHoverStore() {
  let hovered: string | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => hovered,
    set: (next: string | null) => {
      if (next === hovered) return
      hovered = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

type HoverStore = ReturnType<typeof createHoverStore>

function Legend({
  label,
  value,
  hover,
  children,
}: {
  label: string
  value: string
  hover: HoverStore
  children?: React.ReactNode
}) {
  const hovered = useSyncExternalStore(hover.subscribe, hover.get, hover.get)

  return (
    <legend className="mb-2.5 flex min-h-8 w-full items-center justify-between gap-3 text-sm font-medium">
      {label}
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate text-[13px] font-normal text-muted-foreground">
          {hovered ?? value}
        </span>
        {children}
      </span>
    </legend>
  )
}

/** Mouse only: a touch "hover" would stick after the tap. */
function hoverHandlers(hover: HoverStore) {
  return {
    onPointerOver: (event: PointerEvent<HTMLFieldSetElement>) => {
      if (event.pointerType !== "mouse") return
      const { target } = event
      const tile =
        target instanceof Element
          ? target.closest<HTMLElement>("[data-hint]")
          : null
      hover.set(tile?.dataset.hint ?? null)
    },
    onPointerLeave: () => hover.set(null),
  }
}

/** The radios are controlled by `checked`; the fieldset hears the change. */
const noop = () => {}

const TILE =
  "grid aspect-square w-full place-items-center overflow-hidden rounded-xl border bg-card transition-[border-color,box-shadow] duration-150 ease-(--ease-out-strong)"
const TILE_STATE =
  "peer-checked:border-foreground peer-checked:shadow-[0_0_0_1px_var(--foreground)] peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 hover:border-foreground/25"

const Swatch = memo(function Swatch({
  palette,
  group,
  checked,
}: {
  palette: keyof typeof PALETTES
  group: string
  checked: boolean
}) {
  return (
    <label
      title={PALETTES[palette].label}
      data-hint={PALETTES[palette].label}
      className="grid h-11 w-full cursor-pointer place-items-center transition-[scale] duration-150 ease-(--ease-out-strong) active:scale-[0.94]"
    >
      <input
        type="radio"
        name={group}
        value={palette}
        checked={checked}
        onChange={noop}
        aria-label={PALETTES[palette].label}
        className="peer sr-only"
      />
      <span
        className="size-7 rounded-full shadow-[inset_0_0_0_1px_oklch(0_0_0/0.08)] ring-offset-2 ring-offset-card transition-[box-shadow] duration-150 peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 dark:shadow-[inset_0_0_0_1px_oklch(1_0_0/0.1)]"
        style={{ background: PALETTE_SWATCHES[palette] }}
      />
    </label>
  )
})

const ShapeTile = memo(function ShapeTile({
  shape,
  palette,
  name,
  group,
  checked,
}: {
  shape: keyof typeof SHAPES
  palette: keyof typeof PALETTES
  /** Only the "Inicial" tile reads it; the others get "" so typing skips them. */
  name: string
  group: string
  checked: boolean
}) {
  return (
    <label
      title={SHAPES[shape]}
      data-hint={SHAPES[shape]}
      className="cursor-pointer transition-[scale] duration-150 ease-(--ease-out-strong) active:scale-[0.96]"
    >
      <input
        type="radio"
        name={group}
        value={shape}
        checked={checked}
        onChange={noop}
        aria-label={SHAPES[shape]}
        className="peer sr-only"
      />
      <span className={cn(TILE, TILE_STATE, "p-2.5")}>
        <WorkspaceMark
          mark={{ shape, palette }}
          name={name}
          className="size-full"
        />
      </span>
    </label>
  )
})

/**
 * The last slot. Empty, it is a button that opens the file picker; with a
 * picture it is a radio like the shapes (choosing it again replaces the
 * picture, see the fieldset's click).
 */
const UploadTile = memo(function UploadTile({
  logo,
  checked,
  group,
  loading,
  onOpen,
}: {
  logo: string | null
  checked: boolean
  group: string
  loading: boolean
  onOpen: () => void
}) {
  if (!logo) {
    return (
      <button
        type="button"
        title="Enviar logo"
        data-hint="Enviar logo"
        aria-label="Enviar logo"
        disabled={loading}
        onClick={onOpen}
        className={cn(
          TILE,
          "cursor-pointer border-dashed text-muted-foreground transition-[border-color,color,scale] outline-none group-data-[over=true]/picker:border-foreground group-data-[over=true]/picker:text-foreground hover:border-foreground/40 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.96]"
        )}
      >
        {loading ? (
          <Spinner aria-hidden className="size-5" />
        ) : (
          <IconUpload aria-hidden className="size-5" stroke={1.5} />
        )}
      </button>
    )
  }

  return (
    <label
      title={checked ? "Trocar logo" : "Seu logo"}
      data-hint={checked ? "Trocar logo" : "Seu logo"}
      className="cursor-pointer transition-[scale] duration-150 ease-(--ease-out-strong) active:scale-[0.96]"
    >
      <input
        type="radio"
        name={group}
        value="upload"
        checked={checked}
        onChange={noop}
        // A radio that is already chosen fires no change: for the picture,
        // that second tap is "trocar".
        onClick={checked ? onOpen : undefined}
        aria-label="Seu logo"
        className="peer sr-only"
      />
      <span className={cn(TILE, TILE_STATE, "relative")}>
        <img
          src={logo}
          alt=""
          // Logos are arbitrary third-party URLs: do not leak the app's address.
          referrerPolicy="no-referrer"
          className="size-full object-cover"
        />
        {loading ? (
          <span className="absolute inset-0 grid place-items-center bg-card/70">
            <Spinner aria-hidden className="size-5" />
          </span>
        ) : null}
      </span>
    </label>
  )
})

function isPalette(value: string): value is keyof typeof PALETTES {
  return PALETTE_KEYS.some((key) => key === value)
}

function isShape(value: string): value is keyof typeof SHAPES {
  return SHAPE_KEYS.some((key) => key === value)
}

/** The crop of a picked file, in a dialog: the picker stays where it was. */
export function CropDialog({
  editor,
  quiet,
}: {
  editor: LogoEditor["editor"]
  quiet: boolean
}) {
  const stageRef = useRef<HTMLDivElement>(null)
  const open = editor.phase === "cropping" && editor.source !== null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) editor.cancelCrop()
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={stageRef}
        className="max-w-[calc(100%-2rem)] sm:max-w-sm"
      >
        <DialogHeader>
          <DialogTitle>Ajustar logo</DialogTitle>
          <DialogDescription>
            Arraste e use o zoom para enquadrar.
          </DialogDescription>
        </DialogHeader>
        {editor.source ? (
          <div className="flex flex-col gap-3">
            <CropStage
              source={editor.source}
              crop={editor.crop}
              onCropChange={editor.setCrop}
              shape="square"
              label="Enquadramento do logo"
              disabled={editor.exporting}
              stageRef={stageRef}
              className="mx-auto w-full max-w-72"
            />
            <ZoomControl
              crop={editor.crop}
              onCropChange={editor.setCrop}
              disabled={editor.exporting}
            />
          </div>
        ) : null}
        <DialogFooter className="max-sm:gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={editor.exporting}
            onClick={editor.cancelCrop}
            className="max-sm:h-11"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={editor.exporting}
            aria-busy={editor.exporting}
            onClick={() => void editor.save()}
            className="max-sm:h-11"
          >
            {editor.exporting ? <Spinner aria-hidden /> : null}
            {quiet ? "Usar logo" : "Salvar logo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The live preview: the logo (or the mark) the workspace has right now. */
export function LookPreview({
  name,
  logo,
  mark,
  size = "2xl",
  className,
}: {
  name: string
  logo: string | null
  mark: Mark
  size?: "2xl" | "3xl"
  className?: string
}) {
  // A new key on every change replays the short pop: the preview answers a tap.
  const key = logo ? "logo" : `${mark.shape}-${mark.palette}`

  return (
    <span key={key} className={cn("block animate-pop-in", className)}>
      <WorkspaceLogo name={name} logo={logo} mark={mark} size={size} />
    </span>
  )
}

export function MarkPicker({
  look,
  onLookChange,
  name,
  logoEditor,
  quiet = false,
  disabled = false,
}: {
  look: WorkspaceLook
  onLookChange: (look: WorkspaceLook) => void
  /** For the "Inicial" shape, while it is being typed. */
  name: string
  logoEditor: LogoEditor
  /** Not stored yet (a workspace being created): the crop only hands over a blob. */
  quiet?: boolean
  disabled?: boolean
}) {
  const id = useId()
  const { editor, picker } = logoEditor
  const [paletteHover] = useState(createHoverStore)
  const [shapeHover] = useState(createHoverStore)
  const drop = useFileDrop(editor.pick, disabled || editor.phase !== "idle")

  const logo = editor.shown
  const logoChosen = lookLogo(look, editor) !== null
  const busy = editor.phase === "loading" || editor.phase === "uploading"
  const initial = name || "Workspace"

  return (
    <div
      {...drop.dropProps}
      data-over={drop.over}
      aria-busy={busy}
      className="group/picker flex w-full flex-col gap-6"
    >
      <input {...picker.inputProps} />
      <output className="sr-only">
        {editor.phase === "uploading" ? "Enviando logo" : ""}
      </output>

      <fieldset
        disabled={disabled}
        className="flex min-w-0 flex-col disabled:opacity-60"
        {...hoverHandlers(shapeHover)}
        onChange={(event: ChangeEvent<HTMLFieldSetElement>) => {
          const { target } = event
          if (!(target instanceof HTMLInputElement)) return
          if (target.value === "upload") {
            onLookChange({ ...look, useLogo: true })
          } else if (isShape(target.value)) {
            onLookChange({
              mark: { ...look.mark, shape: target.value },
              useLogo: false,
            })
          }
        }}
      >
        <Legend
          label="Forma"
          value={logoChosen ? "Seu logo" : SHAPES[look.mark.shape]}
          hover={shapeHover}
        >
          <button
            type="button"
            aria-label="Sortear outra marca"
            title="Sortear outra marca"
            onClick={() => onLookChange({ mark: randomMark(), useLogo: false })}
            className="-my-1.5 -mr-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-[color,background-color,scale] duration-150 ease-(--ease-out-strong) outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.94] max-sm:-mr-3.5 max-sm:size-11"
          >
            <IconDice5 aria-hidden className="size-4" />
          </button>
        </Legend>
        <div className="grid grid-cols-5 gap-2">
          {SHAPE_KEYS.map((shape) => (
            <ShapeTile
              key={shape}
              shape={shape}
              palette={look.mark.palette}
              name={shape === "inicial" ? initial : ""}
              group={`${id}-forma`}
              checked={!logoChosen && look.mark.shape === shape}
            />
          ))}
          <UploadTile
            logo={logo}
            checked={logoChosen}
            group={`${id}-forma`}
            loading={busy}
            onOpen={picker.open}
          />
        </div>
      </fieldset>

      <fieldset
        disabled={disabled}
        className="flex min-w-0 flex-col disabled:opacity-60"
        {...hoverHandlers(paletteHover)}
        onChange={(event: ChangeEvent<HTMLFieldSetElement>) => {
          const { target } = event
          if (target instanceof HTMLInputElement && isPalette(target.value)) {
            onLookChange({
              mark: { ...look.mark, palette: target.value },
              useLogo: false,
            })
          }
        }}
      >
        <Legend
          label="Cor"
          value={PALETTES[look.mark.palette].label}
          hover={paletteHover}
        />
        <div className="grid grid-cols-5 gap-2">
          {PALETTE_KEYS.map((palette) => (
            <Swatch
              key={palette}
              palette={palette}
              group={`${id}-cor`}
              checked={look.mark.palette === palette}
            />
          ))}
        </div>
      </fieldset>

      <CropDialog editor={editor} quiet={quiet} />
    </div>
  )
}
