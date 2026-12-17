import { z } from "zod"

import { isImageContentType } from "./policy"
import { IMAGE_MAX_BYTES } from "./shared"

/** Strict, so a typo'd or future field is rejected instead of ignored. */
export const uploadUrlBody = z.strictObject({
  contentType: z.string().refine(isImageContentType, {
    message: "Only WebP and JPEG are accepted",
    params: { apiCode: "IMAGE_TYPE" },
  }),
  size: z
    .number()
    .int()
    .min(1)
    .refine((size) => size <= IMAGE_MAX_BYTES, {
      message: "The image is over 1 MB",
      params: { apiCode: "IMAGE_TOO_LARGE" },
    }),
})

export const imageKey = z.string().min(1).max(512)

export const finalizeBody = z.strictObject({ key: imageKey })
