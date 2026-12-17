import { useCallback, useEffect, useRef, useState } from "react"
import { randomLogoSeed, workspaceLogoUrl } from "api/workspaces-shared"

import { apiErrorMessage } from "@/lib/api"
import {
  clampImageCrop,
  disposeImageSource,
  exportImageBlob,
  ImageError,
  INITIAL_IMAGE_CROP,
  loadImageSource,
  type ImageCrop,
  type ImageSource,
} from "@/lib/images/crop-image"
import type { ImageOps } from "@/lib/images/image-ops"
import { preloadImage } from "@/lib/images/preload"
import { isAbortError } from "@/lib/images/put-file"
import { canStillUndo, resolveUndo, type UndoTarget } from "@/lib/images/undo"
import type { ImageChange } from "@/lib/images/upload-image"
import { isRetryableUpload } from "@/lib/images/upload-retry"
import { toast } from "@/lib/toast"

import { KINDS, type ImageKind } from "./kinds"

export type EditorPhase = "idle" | "loading" | "cropping" | "uploading"

/** Object URLs of a closing crop or a finished upload may still be on screen. */
const RELEASE_DELAY_MS = 600

function release(url: string) {
  window.setTimeout(() => URL.revokeObjectURL(url), RELEASE_DELAY_MS)
}

/**
 * The whole life of one image field: pick a file, crop it, save (optimistic,
 * with real progress and a way to cancel), remove, draw. The surface only
 * renders what this returns.
 *
 * `quiet` is for an image that is not stored yet (a workspace being created):
 * saving just hands the cropped blob to `ops.upload`, with no progress ring
 * and no toast.
 */
export function useImageEditor({
  kind,
  value,
  ops,
  quiet = false,
  disabled = false,
}: {
  kind: ImageKind
  /** What is stored now: a path, a drawn logo, a legacy address or null. */
  value: string | null
  ops: ImageOps
  quiet?: boolean
  /** The surrounding form is busy (e.g. submitting): nothing new may start. */
  disabled?: boolean
}) {
  const copy = KINDS[kind]
  /** The cropped result while it uploads: shown at once (optimistic). */
  const [preview, setPreview] = useState<string | null>(null)
  const [source, setSource] = useState<ImageSource | null>(null)
  const [crop, setCropState] = useState<ImageCrop>(INITIAL_IMAGE_CROP)
  const [phase, setPhaseState] = useState<EditorPhase>("idle")
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  /** The crop is being rendered to a blob, just before the upload starts. */
  const [exporting, setExporting] = useState(false)

  // Refs mirror what handlers must read synchronously: a double click, or a
  // callback in a toast, never sees a stale render.
  const latest = useRef({ ops, value, quiet, disabled })
  const phaseRef = useRef<EditorPhase>("idle")
  const sourceRef = useRef<ImageSource | null>(null)
  const previewRef = useRef<string | null>(null)
  const cropRef = useRef(crop)
  const controllerRef = useRef<AbortController | null>(null)
  const savingRef = useRef(false)
  const busyRef = useRef(false)
  const mountedRef = useRef(false)
  const retryRef = useRef<(blob: Blob) => void>(() => undefined)

  useEffect(() => {
    latest.current = { ops, value, quiet, disabled }
  })

  const setPhase = useCallback((next: EditorPhase) => {
    phaseRef.current = next
    setPhaseState(next)
  }, [])

  // Leaving the page mid-way stops the bytes in flight and frees every URL.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      if (sourceRef.current) disposeImageSource(sourceRef.current)
      if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    }
  }, [])

  const setCrop = useCallback(
    (change: (current: ImageCrop) => ImageCrop) => {
      // The ref moves with the state: a save right after a drag exports it.
      const next = source
        ? clampImageCrop(source, change(cropRef.current))
        : cropRef.current
      cropRef.current = next
      setCropState(next)
    },
    [source]
  )

  const closeSource = useCallback(() => {
    const current = sourceRef.current
    sourceRef.current = null
    setSource(null)
    // The folding stage still shows it for a moment.
    if (current) window.setTimeout(() => disposeImageSource(current), 400)
  }, [])

  const pick = useCallback(
    async (file: File) => {
      if (phaseRef.current !== "idle" || latest.current.disabled) return
      setPhase("loading")
      try {
        const next = await loadImageSource(file)
        if (!mountedRef.current) {
          disposeImageSource(next)
          return
        }
        sourceRef.current = next
        setSource(next)
        cropRef.current = INITIAL_IMAGE_CROP
        setCropState(INITIAL_IMAGE_CROP)
        setPhase("cropping")
      } catch (failure) {
        setPhase("idle")
        toast.error(
          failure instanceof ImageError
            ? failure.message
            : "Não foi possível abrir esta imagem."
        )
      }
    },
    [setPhase]
  )

  const cancelCrop = useCallback(() => {
    if (savingRef.current || phaseRef.current !== "cropping") return
    closeSource()
    setPhase("idle")
  }, [closeSource, setPhase])

  /**
   * Refuses (and says why) a "Desfazer" or "Tentar de novo" that would act
   * on another workspace than the one it was made for.
   */
  const sameScope = useCallback((at: string | null | undefined) => {
    if (latest.current.ops.scope?.() === at) return true
    toast.error("Você trocou de workspace. Refaça a alteração por lá.")
    return false
  }, [])

  const undo = useCallback(async (target: UndoTarget) => {
    try {
      await latest.current.ops.restore?.(target)
    } catch (failure) {
      toast.error(
        apiErrorMessage(failure, "Não foi possível desfazer. Tente novamente.")
      )
    }
  }, [])

  /** The success toast, with the way back when there is one. */
  const announce = useCallback(
    (
      message: string,
      previousValue: string | null,
      change: ImageChange,
      at: string | null | undefined
    ) => {
      const target = resolveUndo(copy.slot, previousValue, change.previousKey)
      const canUndo =
        latest.current.ops.restore !== undefined && target.type !== "none"
      toast.success(
        message,
        canUndo
          ? {
              action: {
                label: "Desfazer",
                onClick: () => {
                  // An older toast must not revert a newer change.
                  if (!canStillUndo(latest.current.value, change.image)) return
                  if (sameScope(at)) void undo(target)
                },
              },
            }
          : undefined
      )
    },
    [copy.slot, sameScope, undo]
  )

  const send = useCallback(
    async (blob: Blob) => {
      if (phaseRef.current === "uploading") return
      const { ops: current, value: previous, quiet: silent } = latest.current
      const at = current.scope?.()
      const controller = new AbortController()
      controllerRef.current = controller

      let url: string | null = null
      if (silent) {
        setPhase("idle")
      } else {
        url = URL.createObjectURL(blob)
        previewRef.current = url
        setPreview(url)
        setProgress(0)
        setPhase("uploading")
      }

      try {
        const change = await current.upload(blob, {
          onProgress: setProgress,
          signal: controller.signal,
        })
        if (!silent) announce(copy.updated, previous, change, at)
      } catch (failure) {
        // A cancel is not a failure: nothing to say.
        if (!isAbortError(failure)) {
          toast.error(copy.uploadFailed, {
            description: apiErrorMessage(
              failure,
              "Confira a conexão e tente de novo."
            ),
            ...(isRetryableUpload(failure)
              ? {
                  action: {
                    label: "Tentar de novo",
                    onClick: () => {
                      if (sameScope(at)) retryRef.current(blob)
                    },
                  },
                }
              : {}),
          })
        }
      } finally {
        controllerRef.current = null
        if (url) {
          previewRef.current = null
          release(url)
        }
        setPreview(null)
        setPhase("idle")
      }
    },
    [announce, copy.updated, copy.uploadFailed, sameScope, setPhase]
  )

  useEffect(() => {
    // Same cropped blob, no second export.
    retryRef.current = (blob) => void send(blob)
  }, [send])

  const save = useCallback(async () => {
    const current = sourceRef.current
    if (!current || savingRef.current || latest.current.disabled) return
    savingRef.current = true
    setExporting(true)

    let blob: Blob
    try {
      blob = await exportImageBlob(current, cropRef.current)
    } catch (failure) {
      savingRef.current = false
      setExporting(false)
      toast.error(
        failure instanceof Error
          ? failure.message
          : "Não foi possível preparar a imagem. Tente outra foto."
      )
      return
    }

    // The crop folds away now: the field shows the result while it uploads.
    closeSource()
    setExporting(false)
    savingRef.current = false
    void send(blob)
  }, [closeSource, send])

  const cancelUpload = useCallback(() => {
    controllerRef.current?.abort()
  }, [])

  const remove = useCallback(async () => {
    const { ops: current, value: previous } = latest.current
    if (!current.remove || busyRef.current || latest.current.disabled) return
    const at = current.scope?.()
    busyRef.current = true
    setBusy(true)
    try {
      const change = await current.remove()
      announce(copy.removed, previous, change, at)
    } catch (failure) {
      toast.error(apiErrorMessage(failure, copy.removeFailed))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [announce, copy.removeFailed, copy.removed])

  const draw = useCallback(async () => {
    const { ops: current, value: previous, quiet: silent } = latest.current
    if (!current.draw || busyRef.current || latest.current.disabled) return
    const at = current.scope?.()
    busyRef.current = true
    setBusy(true)
    try {
      const seed = randomLogoSeed()
      // The new logo is cached before it replaces the old one: no monogram flash.
      await preloadImage(workspaceLogoUrl(seed))
      if (!sameScope(at)) return
      const change = await current.draw(seed)
      if (!silent) announce(copy.updated, previous, change, at)
    } catch (failure) {
      toast.error(
        apiErrorMessage(failure, "Não foi possível salvar. Tente novamente.")
      )
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [announce, copy.updated, sameScope])

  const shown = preview ?? value

  return {
    /** What the field shows: the optimistic crop while uploading. */
    shown,
    hasImage: shown !== null,
    canRemove: ops.remove !== undefined,
    canDraw: ops.draw !== undefined,
    phase,
    progress,
    busy,
    exporting,
    source,
    crop,
    setCrop,
    pick,
    cancelCrop,
    save,
    cancelUpload,
    remove,
    draw,
  }
}

export type ImageEditor = ReturnType<typeof useImageEditor>
