import { memo, useEffect, useId, useRef, useState } from "react"
import { IconMinus, IconPlus } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Slider } from "@workspace/ui/components/slider"
import { cn } from "@workspace/ui/lib/utils"

import { SWIPE_IGNORE } from "@/lib/swipe-ignore"
import {
  CROP_ZOOM_MAX,
  CROP_ZOOM_MIN,
  INITIAL_IMAGE_CROP,
  getImageStageSize,
  type ImageCrop,
  type ImageSource,
} from "@/lib/images/crop-image"

import { SHAPE_RADIUS, type CropShape } from "./kinds"

type UpdateCrop = (change: (current: ImageCrop) => ImageCrop) => void

const KEY_STEP = 0.02
const ZOOM_STEP = 0.1
/** How much of the stage the crop mask takes; the rest shows the image dimmed. */
const DEFAULT_MASK_FRACTION = 0.8

/**
 * The picture placed by the crop. The box it sits in is the 1x1 "stage unit"
 * of the crop model, so `cqw` (1% of that box) makes the same state render at
 * any size: the big stage, the live thumbnail and the 512px export agree.
 */
function CropImage({ source, crop }: { source: ImageSource; crop: ImageCrop }) {
  const size = getImageStageSize(source, crop.zoom)

  return (
    <img
      src={source.url}
      alt=""
      draggable={false}
      className="pointer-events-none absolute top-1/2 left-1/2 max-w-none select-none"
      style={{
        width: `${size.width * 100}%`,
        height: `${size.height * 100}%`,
        transform: `translate(calc(-50% + ${crop.x * 100}cqw), calc(-50% + ${crop.y * 100}cqw))`,
      }}
    />
  )
}

/** A live, small rendering of the crop, in the shape it will be saved as. */
export function CropPreview({
  source,
  crop,
  shape,
  className,
}: {
  source: ImageSource
  crop: ImageCrop
  shape: CropShape
  className?: string
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "[container-type:inline-size] relative overflow-hidden bg-muted",
        SHAPE_RADIUS[shape],
        className
      )}
    >
      <CropImage source={source} crop={crop} />
    </div>
  )
}

/**
 * The crop surface: drag to move, pinch or wheel to zoom, arrows and + / -
 * from the keyboard. The picture runs under a dimmed frame so the person sees
 * what the mask leaves out. Tracking is direct: the image is the finger.
 */
export const CropStage = memo(function CropStage({
  source,
  crop,
  onCropChange,
  shape,
  label,
  disabled = false,
  className,
  stageRef,
  mask = DEFAULT_MASK_FRACTION,
}: {
  source: ImageSource
  crop: ImageCrop
  onCropChange: UpdateCrop
  shape: CropShape
  label: string
  /** The mask's share of the stage, 0 to 1. */
  mask?: number
  disabled?: boolean
  className?: string
  /** For `initialFocus`: the stage is where the keyboard starts. */
  stageRef?: React.RefObject<HTMLDivElement | null>
}) {
  const hintId = useId()
  const ownRef = useRef<HTMLDivElement>(null)
  const viewport = stageRef ?? ownRef
  const box = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const latest = useRef({ crop, disabled, onCropChange })
  const [dragging, setDragging] = useState(false)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    latest.current = { crop, disabled, onCropChange }
  })

  // Wheel needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const element = viewport.current
    if (!element) return undefined

    function onWheel(event: WheelEvent) {
      event.preventDefault()
      if (latest.current.disabled) return
      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * 16
          : event.deltaY
      // A trackpad pinch arrives as ctrl + wheel with small deltas.
      const rate = event.ctrlKey ? 0.01 : 0.0015
      latest.current.onCropChange((current) => ({
        ...current,
        zoom: current.zoom * Math.exp(-delta * rate),
      }))
    }

    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  }, [viewport])

  function boxSize() {
    return box.current?.getBoundingClientRect().width || 1
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    })
    setDragging(true)
    setTouched(true)

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = {
        distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        zoom: crop.zoom,
      }
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId)
    if (disabled || !previous) return

    const next = { x: event.clientX, y: event.clientY }
    pointers.current.set(event.pointerId, next)
    const size = boxSize()

    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.distance
      const base = pinch.current.zoom
      // The midpoint travels half of this pointer's own movement.
      onCropChange((current) => ({
        zoom: base * ratio,
        x: current.x + (next.x - previous.x) / 2 / size,
        y: current.y + (next.y - previous.y) / 2 / size,
      }))
      return
    }

    onCropChange((current) => ({
      ...current,
      x: current.x + (next.x - previous.x) / size,
      y: current.y + (next.y - previous.y) / size,
    }))
  }

  function onPointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
    pinch.current = null
    if (pointers.current.size === 0) setDragging(false)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (disabled || event.metaKey || event.ctrlKey || event.altKey) return
    const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const move = moves[event.key]
    setTouched(true)

    if (move) {
      event.preventDefault()
      onCropChange((current) => ({
        ...current,
        x: current.x + move[0],
        y: current.y + move[1],
      }))
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault()
      onCropChange((current) => ({
        ...current,
        zoom: current.zoom + ZOOM_STEP,
      }))
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault()
      onCropChange((current) => ({
        ...current,
        zoom: current.zoom - ZOOM_STEP,
      }))
    } else if (event.key === "Home" || event.key === "0") {
      event.preventDefault()
      onCropChange(() => INITIAL_IMAGE_CROP)
    }
  }

  const inset = `${((1 - mask) / 2) * 100}%`

  return (
    <>
      {/* A custom pointer + keyboard surface: `application` is the honest role,
          and the sr-only hint below says how to use it. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={viewport}
        role="application"
        aria-roledescription="área de enquadramento"
        aria-label={label}
        aria-describedby={hintId}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        data-dragging={dragging}
        {...SWIPE_IGNORE}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onKeyDown={onKeyDown}
        className={cn(
          "group/stage relative aspect-square w-full cursor-grab touch-none overflow-hidden rounded-xl bg-neutral-950 outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing aria-disabled:cursor-default aria-disabled:opacity-60 motion-safe:transition-opacity motion-safe:duration-150",
          className
        )}
      >
        <div
          ref={box}
          className="[container-type:inline-size] absolute"
          style={{ inset }}
        >
          <CropImage source={source} crop={crop} />
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-0 overflow-hidden shadow-[0_0_0_100vmax_rgb(0_0_0/0.58)] ring-1 ring-white/70 ring-inset",
              SHAPE_RADIUS[shape]
            )}
          >
            {/* Thirds, only while a finger or the mouse is on the stage. */}
            <div className="absolute inset-0 opacity-0 transition-opacity duration-150 ease-out group-data-[dragging=true]/stage:opacity-100">
              <span className="absolute inset-y-0 left-1/3 w-px bg-white/35" />
              <span className="absolute inset-y-0 left-2/3 w-px bg-white/35" />
              <span className="absolute inset-x-0 top-1/3 h-px bg-white/35" />
              <span className="absolute inset-x-0 top-2/3 h-px bg-white/35" />
            </div>
          </div>
        </div>
        {/* The hint lives in the band under the mask (as tall as the stage's
            margin), centered in it: it never touches the mask edge. */}
        <div
          aria-hidden
          data-touched={touched}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center transition-opacity duration-200 ease-out data-[touched=true]:opacity-0"
          style={{ height: inset }}
        >
          <p className="rounded-full bg-black/55 px-2 text-[11px] leading-5 whitespace-nowrap text-white/85">
            Arraste para mover
          </p>
        </div>
      </div>
      <p id={hintId} className="sr-only">
        Use as setas para mover, Shift para mover mais rápido, mais e menos para
        ampliar e Home para voltar ao início.
      </p>
    </>
  )
})

/** Minus, slider, plus: the slider for the hand, the buttons for precision. */
export function ZoomControl({
  crop,
  onCropChange,
  disabled = false,
  className,
}: {
  crop: ImageCrop
  onCropChange: UpdateCrop
  disabled?: boolean
  className?: string
}) {
  const percent = Math.round(crop.zoom * 100)

  return (
    <div
      className={cn("flex items-center gap-1 text-muted-foreground", className)}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Diminuir zoom"
        disabled={disabled || crop.zoom <= CROP_ZOOM_MIN}
        onClick={() =>
          onCropChange((current) => ({ ...current, zoom: current.zoom - 0.25 }))
        }
        className="shrink-0 rounded-lg max-sm:size-11"
        {...SWIPE_IGNORE}
      >
        <IconMinus aria-hidden />
      </Button>
      <Slider
        aria-label="Zoom"
        aria-valuetext={`${percent}%`}
        min={CROP_ZOOM_MIN}
        max={CROP_ZOOM_MAX}
        step={0.01}
        value={crop.zoom}
        disabled={disabled}
        className="min-w-0 flex-1"
        onValueChange={(value) =>
          onCropChange((current) => ({ ...current, zoom: value }))
        }
        {...SWIPE_IGNORE}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Ampliar zoom"
        disabled={disabled || crop.zoom >= CROP_ZOOM_MAX}
        onClick={() =>
          onCropChange((current) => ({ ...current, zoom: current.zoom + 0.25 }))
        }
        className="shrink-0 rounded-lg max-sm:size-11"
        {...SWIPE_IGNORE}
      >
        <IconPlus aria-hidden />
      </Button>
    </div>
  )
}
