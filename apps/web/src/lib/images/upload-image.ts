import { IMAGE_CONTENT_TYPES, type ImageContentType } from "api/images-shared"

import { ApiError } from "@/lib/api"
import { putFile } from "@/lib/images/put-file"

/** What the server answers once an image is saved or removed. */
export type ImageChange = {
  /** The stored value now: a `/api/images/...` path, a drawn logo or null. */
  image: string | null
  /** Tmp key of the replaced upload; finalizing it again undoes the change. */
  previousKey: string | null
}

export type UploadOptions = {
  onProgress: (progress: number) => void
  signal: AbortSignal
}

/** The two server calls around the PUT, which differ per slot. */
export type UploadRoutes = {
  createUrl: (body: {
    contentType: ImageContentType
    size: number
  }) => Promise<{ url: string; headers: Record<string, string>; key: string }>
  finalize: (key: string) => Promise<ImageChange>
}

function contentTypeOf(blob: Blob) {
  return IMAGE_CONTENT_TYPES.find((type) => type === blob.type)
}

/**
 * Sends a cropped image: asks for a signed URL, PUTs the bytes (with real
 * progress) and finalizes. The signal stops it between steps and during the
 * PUT; once every byte is sent the finalize runs to the end, so an abort
 * then is not honoured (the UI disables cancel at 100%).
 */
export async function uploadImage(
  blob: Blob,
  routes: UploadRoutes,
  { onProgress, signal }: UploadOptions
): Promise<ImageChange> {
  const contentType = contentTypeOf(blob)
  if (!contentType) {
    throw new ApiError("IMAGE_TYPE", "Only WebP and JPEG are accepted", 400)
  }

  signal.throwIfAborted()
  const { url, headers, key } = await routes.createUrl({
    contentType,
    size: blob.size,
  })

  signal.throwIfAborted()
  await putFile(url, blob, headers, onProgress, signal)

  return routes.finalize(key)
}
