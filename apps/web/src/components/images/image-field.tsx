import { useEffect, useRef } from "react"
import {
  AnimatePresence,
  domAnimation,
  LazyMotion,
  m,
  useReducedMotion,
} from "motion/react"
import { IconUpload } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Spinner } from "@workspace/ui/components/spinner"
import { cn } from "@workspace/ui/lib/utils"

import type { ImageOps } from "@/lib/images/image-ops"
import { EASE_OUT_STRONG } from "@/lib/motion"

import { CropPreview, CropStage, ZoomControl } from "./crop-stage"
import { DrawButton, RemoveButton, UploadStatus } from "./field-parts"
import { EditOverlay, ImageSlot } from "./image-slot"
import { KINDS, SHAPE_RADIUS, type ImageKind } from "./kinds"
import { useFileDrop, useFilePicker } from "./use-file-input"
import { useImageEditor } from "./use-image-editor"

/** The unfold: the row grows (height) while the stage grows out of the avatar. */
const OPEN_MS = 0.26
/** The fold is quicker: the person has already decided. */
const CLOSE_MS = 0.18

/**
 * A photo or a logo, edited in place. The row is the avatar, what it is and
 * its actions; picking a file unfolds the crop stage below it (the avatar
 * becomes a live preview), and saving folds it back, leaving a thin ring on
 * the avatar that tracks the upload.
 *
 * The layout answers to the field's own width (container queries), not the
 * window's: below 32rem the crop stacks (stage, title, zoom, actions) and
 * the actions drop under the text; above it they sit side by side.
 */
export function ImageField({
  kind,
  name,
  value,
  ops,
  description,
  quiet = false,
  disabled = false,
  className,
}: {
  kind: ImageKind
  /** For the monogram, while there is no image. */
  name: string
  /** What is stored now. */
  value: string | null
  ops: ImageOps
  description?: string
  /** Not stored yet (a workspace being created): no ring, no toast. */
  quiet?: boolean
  /** The form around it is busy (submitting): nothing new can start. */
  disabled?: boolean
  /** Padding and border of the place the field sits in. */
  className?: string
}) {
  const copy = KINDS[kind]
  const reduce = useReducedMotion() ?? false
  const editor = useImageEditor({ kind, value, ops, quiet, disabled })
  const picker = useFilePicker(editor.pick)

  const cropping = editor.phase === "cropping" && editor.source !== null
  const uploading = editor.phase === "uploading"
  const loading = editor.phase === "loading"
  const idle = editor.phase === "idle"
  const free = idle && !disabled
  const drop = useFileDrop(editor.pick, !free)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const regionRef = useRef<HTMLFieldSetElement>(null)
  const wasCropping = useRef(false)
  const wasUploading = useRef(false)
  /** Focus is somewhere in the field (a removed control keeps it true). */
  const focusInside = useRef(false)

  // Focus follows the stage: in when it opens, back to the avatar (or to the
  // cancel button, while it uploads) when it folds away.
  useEffect(() => {
    if (cropping) {
      stageRef.current?.focus({ preventScroll: true })
    } else if (wasCropping.current) {
      ;(triggerRef.current ?? cancelRef.current)?.focus({ preventScroll: true })
    }
    wasCropping.current = cropping
  }, [cropping])

  // The focused "Cancelar" unmounts at 100% (and the upload may fail): when
  // it ends, focus goes back to the avatar, but only if it was in the field.
  useEffect(() => {
    if (uploading) {
      wasUploading.current = true
    } else if (wasUploading.current) {
      wasUploading.current = false
      if (focusInside.current)
        triggerRef.current?.focus({ preventScroll: true })
    }
  }, [uploading])

  // On a phone the unfolded editor can end below the fold, with Salvar out of
  // sight: once it has grown, bring the whole of it into view.
  useEffect(() => {
    if (!cropping) return undefined
    const timer = window.setTimeout(
      () => {
        regionRef.current?.scrollIntoView({
          block: "nearest",
          behavior: reduce ? "auto" : "smooth",
        })
      },
      reduce ? 0 : OPEN_MS * 1000
    )
    return () => window.clearTimeout(timer)
  }, [cropping, reduce])

  const region = {
    initial: reduce ? { opacity: 0 } : { height: 0, opacity: 0 },
    animate: reduce
      ? { opacity: 1, transition: { duration: 0.12 } }
      : {
          height: "auto",
          opacity: 1,
          transition: { duration: OPEN_MS, ease: EASE_OUT_STRONG },
        },
    exit: reduce
      ? { opacity: 0, transition: { duration: 0.1 } }
      : {
          height: 0,
          opacity: 0,
          transition: { duration: CLOSE_MS, ease: EASE_OUT_STRONG },
        },
  }

  // One slot all along: while cropping, the live preview fades in over the
  // photo (and back out), so the avatar never jumps between two elements.
  const slot = (
    <ImageSlot
      name={name}
      src={editor.shown}
      shape={copy.shape}
      size={copy.size}
      uploading={uploading}
      progress={editor.progress}
      loading={loading}
      dropActive={drop.over}
      onCancelUpload={editor.cancelUpload}
      cancelLabel="Cancelar envio"
    >
      {idle ? <EditOverlay shape={copy.shape} /> : null}
      <AnimatePresence initial={false}>
        {cropping ? (
          <m.div
            key="preview"
            aria-hidden
            initial={{ opacity: 0 }}
            animate={{
              opacity: 1,
              transition: {
                duration: reduce ? 0.12 : 0.2,
                ease: EASE_OUT_STRONG,
              },
            }}
            exit={{
              opacity: 0,
              transition: {
                duration: reduce ? 0.1 : 0.18,
                ease: EASE_OUT_STRONG,
              },
            }}
            className={cn(
              "absolute inset-0 overflow-hidden",
              SHAPE_RADIUS[copy.shape]
            )}
          >
            <CropPreview
              source={editor.source!}
              crop={editor.crop}
              shape={copy.shape}
              className="size-full"
            />
            <span className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-black/10 ring-inset dark:ring-white/10" />
          </m.div>
        ) : null}
      </AnimatePresence>
    </ImageSlot>
  )

  return (
    <LazyMotion features={domAnimation} strict>
      <div
        {...drop.dropProps}
        onFocus={() => {
          focusInside.current = true
        }}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget)) return
          // A control that unmounts while focused is not the person leaving.
          if (event.target instanceof Node && event.target.isConnected) {
            focusInside.current = false
          }
        }}
        aria-busy={uploading || editor.exporting}
        data-over={drop.over}
        className={cn(
          "@container/field transition-colors duration-150 ease-out data-[over=true]:bg-muted/40",
          className
        )}
      >
        <input {...picker.inputProps} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {idle ? (
            <button
              ref={triggerRef}
              type="button"
              disabled={disabled}
              aria-label={editor.hasImage ? copy.replace : copy.pick}
              onClick={picker.open}
              className={cn(
                "group/edit shrink-0 cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:transition-[scale] motion-safe:duration-150 motion-safe:active:scale-[0.97]",
                SHAPE_RADIUS[copy.shape]
              )}
            >
              {slot}
            </button>
          ) : (
            slot
          )}

          <div className="min-w-0 flex-1 basis-40">
            <p className="text-sm font-medium">{copy.label}</p>
            <p className="mt-0.5 max-w-prose text-[13px] text-pretty text-muted-foreground">
              {description ?? copy.description}
            </p>
          </div>

          {/* min-h = the buttons: swapping them for the status never moves the row. */}
          <div className="flex min-h-8 w-full shrink-0 items-center gap-1 max-sm:min-h-11 @lg/field:w-auto">
            {uploading ? (
              <>
                <UploadStatus kind={kind} progress={editor.progress} />
                {editor.progress < 100 ? (
                  <Button
                    ref={cancelRef}
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={editor.cancelUpload}
                    className="rounded-lg max-sm:h-11"
                  >
                    Cancelar
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!free}
                  onClick={picker.open}
                  className="flex-1 rounded-lg max-sm:h-11 @lg/field:flex-none"
                >
                  {loading ? (
                    <Spinner aria-hidden />
                  ) : (
                    <IconUpload aria-hidden data-icon="inline-start" />
                  )}
                  {editor.hasImage ? copy.replace : copy.pick}
                </Button>
                {editor.canDraw ? (
                  <DrawButton editor={editor} disabled={!free} />
                ) : null}
                {editor.canRemove && editor.hasImage ? (
                  <RemoveButton kind={kind} editor={editor} disabled={!free} />
                ) : null}
              </>
            )}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {cropping ? (
            <m.fieldset
              key="crop"
              ref={regionRef}
              aria-label={copy.cropTitle}
              initial={region.initial}
              animate={region.animate}
              exit={region.exit}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation()
                  editor.cancelCrop()
                }
              }}
              className="m-0 -mx-1 min-w-0 scroll-mb-4 overflow-hidden border-0 px-1 py-0"
            >
              <div className="flex flex-col gap-4 pt-5 pb-1 @lg/field:flex-row @lg/field:gap-5">
                {/* The lead: it settles in from the avatar's corner and folds back. */}
                <m.div
                  initial={reduce ? false : { scale: 0.92, opacity: 0 }}
                  animate={{
                    scale: 1,
                    opacity: 1,
                    transition: { duration: OPEN_MS, ease: EASE_OUT_STRONG },
                  }}
                  exit={
                    reduce
                      ? { opacity: 0, transition: { duration: 0.1 } }
                      : {
                          scale: 0.92,
                          opacity: 0,
                          transition: {
                            duration: CLOSE_MS,
                            ease: EASE_OUT_STRONG,
                          },
                        }
                  }
                  style={{ transformOrigin: "0% 0%" }}
                  className="w-full max-w-80 shrink-0 self-center @lg/field:w-64 @lg/field:self-start"
                >
                  <CropStage
                    source={editor.source!}
                    crop={editor.crop}
                    onCropChange={editor.setCrop}
                    shape={copy.shape}
                    label={copy.stage}
                    disabled={editor.exporting}
                    stageRef={stageRef}
                  />
                </m.div>
                {/* Support: it arrives with the row, not after the stage. */}
                <div className="flex min-w-0 flex-1 flex-col gap-4 @lg/field:justify-between @lg/field:gap-5">
                  <div className="flex flex-col gap-3">
                    <div>
                      <p className="text-sm font-medium">{copy.cropTitle}</p>
                      <p className="mt-0.5 text-[13px] text-muted-foreground">
                        {copy.cropHint}
                      </p>
                    </div>
                    <ZoomControl
                      crop={editor.crop}
                      onCropChange={editor.setCrop}
                      disabled={editor.exporting}
                    />
                  </div>
                  <div className="flex flex-col-reverse gap-2 @lg/field:flex-row @lg/field:justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={editor.exporting}
                      onClick={editor.cancelCrop}
                      className="h-11 w-full rounded-lg @lg/field:h-9 @lg/field:w-auto"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      disabled={editor.exporting || disabled}
                      aria-busy={editor.exporting}
                      onClick={() => void editor.save()}
                      className="h-11 w-full rounded-lg @lg/field:h-9 @lg/field:w-auto"
                    >
                      {editor.exporting ? <Spinner aria-hidden /> : null}
                      {copy.save}
                    </Button>
                  </div>
                </div>
              </div>
            </m.fieldset>
          ) : null}
        </AnimatePresence>
      </div>
    </LazyMotion>
  )
}
