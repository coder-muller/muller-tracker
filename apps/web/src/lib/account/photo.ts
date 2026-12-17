import { api, unwrap } from "@/lib/api"
import type { UndoTarget } from "@/lib/images/undo"
import {
  uploadImage,
  type ImageChange,
  type UploadOptions,
} from "@/lib/images/upload-image"

const photo = api.api.account.photo

/** Uploads a cropped photo and makes it the profile photo. */
export function uploadPhoto(blob: Blob, options: UploadOptions) {
  return uploadImage(
    blob,
    {
      createUrl: (json) => unwrap(photo["upload-url"].$post({ json })),
      finalize: (key) => unwrap(photo.$put({ json: { key } })),
    },
    options
  )
}

export function removePhoto(): Promise<ImageChange> {
  return unwrap(photo.$delete())
}

/** Puts back what a change replaced (see `resolveUndo`). */
export function restorePhoto(target: UndoTarget): Promise<ImageChange> {
  if (target.type === "upload") {
    return unwrap(photo.$put({ json: { key: target.key } }))
  }
  if (target.type === "remove") return removePhoto()
  return Promise.reject(new Error("There is nothing to restore"))
}
