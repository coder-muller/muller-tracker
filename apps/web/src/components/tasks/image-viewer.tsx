import { useEffect, useRef, useState, type PointerEvent } from "react"
import { createPortal } from "react-dom"
import { IconChevronDown, IconX } from "@tabler/icons-react"

import "./image-viewer.css"

export type ViewerImage = {
  url: string
  width: number
  height: number
  caption: string
}

/** How far or how fast a drag must go to count (the touch gestures). */
const SWITCH_DISTANCE = 80
const SWITCH_SPEED = 0.5
const CLOSE_FRACTION = 0.13
const AXIS_LOCK = 8
const EDGE_RESISTANCE = 0.3
const UPWARD_RESISTANCE = 0.2
const LEAVE_MS = 150

type Drag = {
  id: number
  x: number
  y: number
  at: number
  axis: "x" | "y" | null
}

/**
 * Looks at one image of a set over a blurred, dimmed page. Keys: left and
 * right switch, Escape closes, Tab stays inside. On touch the picture follows
 * the finger 1:1: sideways switches, down closes. The caller gets focus back
 * through `onClose` (with the image that was showing).
 */
export function ImageViewer({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: readonly ViewerImage[]
  index: number
  onIndexChange: (index: number) => void
  onClose: (index: number) => void
}) {
  const root = useRef<HTMLDialogElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [state, setState] = useState<"from" | "in" | "out">("from")
  const leaving = useRef(false)
  const image = images[index]

  const close = () => {
    if (leaving.current) return
    leaving.current = true
    setState("out")
    window.setTimeout(
      () => latest.current.onClose(latest.current.index),
      LEAVE_MS
    )
  }
  const step = (by: number) => {
    const next = latest.current.index + by
    if (next < 0 || next >= latest.current.count) return
    // At once, so two quick presses before the next render still add up.
    latest.current.index = next
    latest.current.onIndexChange(next)
  }

  // What the window's key handler calls: always the newest props and handlers.
  const latest = useRef({
    index,
    onIndexChange,
    onClose,
    count: images.length,
    close,
    step,
  })
  useEffect(() => {
    latest.current = {
      index,
      onIndexChange,
      onClose,
      count: images.length,
      close,
      step,
    }
  })

  // Two frames, so the first paint is the "from" state and the change animates.
  useEffect(() => {
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setState("in"))
    })
    root.current?.querySelector<HTMLElement>("[data-viewer-close]")?.focus()
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [])

  // Captured on the window, so the app's own shortcuts never hear these keys.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      // Only the keys the viewer handles are taken: Enter and Space still press the focused button.
      if (!["Escape", "ArrowRight", "ArrowLeft", "Tab"].includes(event.key))
        return
      if (event.key === "Escape") latest.current.close()
      else if (event.key === "ArrowRight") latest.current.step(1)
      else if (event.key === "ArrowLeft") latest.current.step(-1)
      else {
        const focusable = [
          ...(root.current?.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled):not([hidden])"
          ) ?? []),
        ]
        const at = focusable.findIndex((el) => el === document.activeElement)
        const next =
          (at + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length
        focusable[next]?.focus()
      }
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [])

  const onPointerDown = (event: PointerEvent<HTMLImageElement>) => {
    if (event.pointerType === "mouse" || drag.current) return
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      at: performance.now(),
      axis: null,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // A pointer that is already gone: the drag simply ends with the next event.
    }
    event.currentTarget.style.transition = "none"
    if (backdrop.current) backdrop.current.style.transition = "none"
  }

  const onPointerMove = (event: PointerEvent<HTMLImageElement>) => {
    const current = drag.current
    if (!current || event.pointerId !== current.id) return
    const dx = event.clientX - current.x
    const dy = event.clientY - current.y
    if (!current.axis) {
      if (Math.hypot(dx, dy) < AXIS_LOCK) return
      current.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y"
    }
    const target = event.currentTarget
    if (current.axis === "x") {
      const { index: at, count } = latest.current
      const edge = (dx > 0 && at === 0) || (dx < 0 && at === count - 1)
      target.style.transform = `translateX(${dx * (edge ? EDGE_RESISTANCE : 1)}px)`
    } else {
      const y = dy > 0 ? dy : dy * UPWARD_RESISTANCE
      target.style.transform = `translateY(${y}px)`
      if (backdrop.current) {
        backdrop.current.style.opacity = String(
          1 - Math.min(Math.max(y, 0) / (window.innerHeight / 3), 1)
        )
      }
    }
  }

  const onPointerEnd = (event: PointerEvent<HTMLImageElement>) => {
    const current = drag.current
    if (!current || event.pointerId !== current.id) return
    drag.current = null
    const target = event.currentTarget
    const dx = event.clientX - current.x
    const dy = event.clientY - current.y
    const speed =
      (current.axis === "x" ? dx : dy) /
      Math.max(performance.now() - current.at, 1)
    target.style.transition = ""
    if (backdrop.current) {
      backdrop.current.style.transition = ""
      backdrop.current.style.opacity = ""
    }
    if (
      current.axis === "x" &&
      (Math.abs(dx) > SWITCH_DISTANCE || Math.abs(speed) > SWITCH_SPEED)
    ) {
      step(dx < 0 ? 1 : -1)
    }
    if (
      current.axis === "y" &&
      (dy > window.innerHeight * CLOSE_FRACTION || speed > SWITCH_SPEED)
    ) {
      close()
      return
    }
    target.style.transform = ""
  }

  if (!image) return null
  const many = images.length > 1

  return createPortal(
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- Escape closes it (window listener); a click outside the picture is the mouse's way
    <dialog
      ref={root}
      open
      className="dlv-vw"
      data-state={state}
      aria-modal="true"
      aria-label={image.caption || "Imagem"}
      onClick={(event) => {
        if (
          event.target === event.currentTarget ||
          event.target === backdrop.current
        )
          close()
      }}
    >
      <div ref={backdrop} className="dlv-vw-bg" />
      <img
        className="dlv-vw-img"
        src={image.url}
        alt={image.caption}
        width={image.width}
        height={image.height}
        draggable={false}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      />
      <button
        type="button"
        data-viewer-close
        className="dlv-vw-x"
        aria-label="Fechar"
        onClick={close}
      >
        <IconX />
      </button>
      <div className="dlv-vw-ui">
        {many ? (
          <button
            type="button"
            data-dir="prev"
            aria-label="Anterior"
            disabled={index === 0}
            onClick={() => step(-1)}
          >
            <IconChevronDown />
          </button>
        ) : null}
        <span className="dlv-vw-cap">{image.caption}</span>
        {many ? (
          <span className="dlv-vw-pos" aria-live="polite">
            {index + 1}/{images.length}
          </span>
        ) : null}
        {many ? (
          <button
            type="button"
            data-dir="next"
            aria-label="Próxima"
            disabled={index === images.length - 1}
            onClick={() => step(1)}
          >
            <IconChevronDown />
          </button>
        ) : null}
      </div>
    </dialog>,
    document.body
  )
}
