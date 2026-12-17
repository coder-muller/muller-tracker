import { useFilePicker } from "@/components/images/use-file-input"
import { useImageEditor } from "@/components/images/use-image-editor"
import type { ImageOps } from "@/lib/images/image-ops"

/**
 * The upload tile's engine: the file picker plus the crop-and-send editor,
 * for the workspace logo. The picker component draws them, and the host reads
 * `editor.shown` for its preview.
 *
 * `quiet` is for a workspace that does not exist yet: saving the crop only
 * hands the blob to `ops.upload`, with no progress and no toast.
 */
export function useLogoEditor({
  value,
  ops,
  quiet = false,
  disabled = false,
}: {
  /** The stored logo, or the picture kept in memory while creating. */
  value: string | null
  ops: ImageOps
  quiet?: boolean
  disabled?: boolean
}) {
  const editor = useImageEditor({
    kind: "workspace",
    value,
    ops,
    quiet,
    disabled,
  })
  const picker = useFilePicker(editor.pick)
  return { editor, picker }
}

export type LogoEditor = ReturnType<typeof useLogoEditor>
