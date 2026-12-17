import type { UndoTarget } from "@/lib/images/undo"
import type { ImageChange, UploadOptions } from "@/lib/images/upload-image"

/**
 * What a field can do to its image. Each slot (photo, logo, a logo still
 * being created) supplies the calls; the editor supplies the experience.
 * A missing `remove`, `draw` or `restore` hides that control.
 */
export type ImageOps = {
  /**
   * What the calls act on when they are made (a workspace id). A "Desfazer" or
   * "Tentar de novo" that finds it changed does nothing: it would write into
   * another workspace.
   */
  scope?: () => string | null
  upload: (blob: Blob, options: UploadOptions) => Promise<ImageChange>
  remove?: () => Promise<ImageChange>
  /** Draws a DiceBear logo from this seed (workspaces only). */
  draw?: (seed: string) => Promise<ImageChange>
  restore?: (target: UndoTarget) => Promise<ImageChange>
}
