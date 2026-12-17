import { useCallback, useRef, useState } from "react"

import { IMAGE_INPUT_ACCEPT } from "@/lib/images/crop-image"

/**
 * A hidden file input opened from any control. No `capture`: phones then
 * offer the camera and the gallery, and the desktop just the files.
 */
export function useFilePicker(onFile: (file: File) => void) {
  const ref = useRef<HTMLInputElement>(null)

  const open = useCallback(() => ref.current?.click(), [])

  const inputProps = {
    ref,
    type: "file",
    accept: IMAGE_INPUT_ACCEPT,
    tabIndex: -1,
    "aria-hidden": true,
    className: "hidden",
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      // The same file picked twice must still fire a change.
      event.target.value = ""
      if (file) onFile(file)
    },
  } as const

  return { open, inputProps }
}

/** Whether a drag carries files (and not text or a link). */
function hasFiles(event: React.DragEvent) {
  return Array.from(event.dataTransfer.types).includes("Files")
}

/**
 * Makes an element a drop target. `over` is true while a file is held above
 * it; the counter keeps the flag steady while the drag crosses children.
 */
export function useFileDrop(onFile: (file: File) => void, disabled = false) {
  const [over, setOver] = useState(false)
  const depth = useRef(0)

  const dropProps = {
    onDragEnter: (event: React.DragEvent) => {
      if (disabled || !hasFiles(event)) return
      event.preventDefault()
      depth.current += 1
      setOver(true)
    },
    onDragOver: (event: React.DragEvent) => {
      if (!hasFiles(event)) return
      // Without this the browser refuses the drop and opens the file, even
      // while busy: then it shows "not allowed" and the drop is ignored.
      event.preventDefault()
      event.dataTransfer.dropEffect = disabled ? "none" : "copy"
    },
    onDragLeave: (event: React.DragEvent) => {
      if (disabled || !hasFiles(event)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setOver(false)
    },
    onDrop: (event: React.DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth.current = 0
      setOver(false)
      if (disabled) return
      const file = event.dataTransfer.files[0]
      if (file) onFile(file)
    },
  }

  return { over: over && !disabled, dropProps }
}
