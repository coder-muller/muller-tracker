import { IconTrash } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { progressStep } from "@/lib/images/progress-step"

import { KINDS, type ImageKind } from "./kinds"
import type { ImageEditor } from "./use-image-editor"

const ICON_BUTTON =
  "rounded-lg text-muted-foreground hover:text-foreground max-sm:size-11"

/** Removes the image; the toast that follows carries the way back. */
export function RemoveButton({
  kind,
  editor,
  disabled,
  className,
}: {
  kind: ImageKind
  editor: ImageEditor
  disabled?: boolean
  className?: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={KINDS[kind].remove}
      disabled={disabled || editor.busy}
      onClick={() => void editor.remove()}
      className={cn(ICON_BUTTON, className)}
    >
      <IconTrash aria-hidden />
    </Button>
  )
}

/** "Enviando… 42%" while it goes, "Salvando…" once everything is sent. */
export function UploadStatus({
  kind,
  progress,
}: {
  kind: ImageKind
  progress: number
}) {
  const step = progressStep(progress)
  return (
    <>
      {/* Polite and sparse: the text only changes every quarter. */}
      <output className="sr-only">
        {step >= 100
          ? "Salvando…"
          : step === 0
            ? KINDS[kind].uploading
            : `${KINDS[kind].uploading}, ${step}%`}
      </output>
      <span
        aria-hidden
        className="text-[13px] text-muted-foreground tabular-nums"
      >
        {progress >= 100 ? "Salvando…" : `Enviando… ${progress}%`}
      </span>
    </>
  )
}
