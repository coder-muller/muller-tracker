import { useState } from "react"
import { IconAlertTriangle } from "@tabler/icons-react"

import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Spinner } from "@workspace/ui/components/spinner"

import type { PrintUpload } from "@/lib/tasks/prints"
import type { TaskImage } from "@/lib/tasks/shared"

/**
 * The task's prints. Each one holds its own aspect ratio from the stored
 * width and height, so nothing jumps when it loads; prints still being sent
 * show their local thumbnail and progress in the same grid.
 */
export function TaskImages({
  images,
  uploads,
  onDismissUpload,
}: {
  images: readonly TaskImage[]
  uploads: readonly PrintUpload[]
  onDismissUpload: (upload: PrintUpload) => void
}) {
  const [zoom, setZoom] = useState<TaskImage | null>(null)
  if (images.length === 0 && uploads.length === 0) return null

  return (
    <>
      <div className="grid gap-3">
        {images.map((image, index) => (
          <button
            key={image.id}
            type="button"
            onClick={() => setZoom(image)}
            aria-label="Ampliar print"
            className="overflow-hidden rounded-xl border bg-muted/30 shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            style={{ aspectRatio: `${image.width} / ${image.height}` }}
          >
            <img
              src={image.url}
              alt={`Print ${index + 1} de ${images.length}`}
              width={image.width}
              height={image.height}
              loading={index === 0 ? "eager" : "lazy"}
              decoding="async"
              className="h-auto w-full"
            />
          </button>
        ))}
        {uploads.map((upload) => (
          <div
            key={upload.id}
            className="relative aspect-video overflow-hidden rounded-xl border bg-muted/30"
          >
            <img
              src={upload.url}
              alt="Print em envio"
              className="size-full object-cover object-top opacity-60"
            />
            {upload.failed ? (
              <button
                type="button"
                onClick={() => onDismissUpload(upload)}
                className="absolute inset-0 flex items-center justify-center gap-2 bg-background/70 text-[13px] text-destructive"
              >
                <IconAlertTriangle className="size-4" />
                Não foi enviado. Toque para tirar.
              </button>
            ) : (
              <div className="absolute inset-x-0 bottom-0 flex h-8 items-center gap-2 bg-background/80 px-3 text-xs text-muted-foreground">
                <progress
                  className="sr-only"
                  aria-label="Enviando print"
                  value={upload.progress}
                  max={100}
                />
                <Spinner className="size-3" />
                <span className="tabular-nums">
                  Enviando {upload.progress}%
                </span>
                <span className="ml-auto h-1 w-24 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full origin-left bg-foreground transition-transform duration-200"
                    style={{ transform: `scaleX(${upload.progress / 100})` }}
                  />
                </span>
              </div>
            )}
          </div>
        ))}
      </div>

      <Dialog
        open={zoom !== null}
        onOpenChange={(open) => (open ? null : setZoom(null))}
      >
        <DialogContent className="max-w-[min(1100px,calc(100vw-2rem))] p-2 sm:max-w-[min(1100px,calc(100vw-2rem))]">
          <DialogTitle className="sr-only">Print anexado</DialogTitle>
          {zoom ? (
            <img
              src={zoom.url}
              alt="Print anexado"
              width={zoom.width}
              height={zoom.height}
              className="h-auto max-h-[85svh] w-full rounded-lg object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
