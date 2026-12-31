import { createUpload, type UploadClient } from "muller-upload"

import { getEnv } from "../env"

let client: UploadClient | undefined

/** Müller Upload, where the images are. Created on first use, as `getEnv` is. */
export function uploads() {
  const env = getEnv()
  client ??= createUpload({
    key: env.MULLER_UPLOAD_KEY,
    url: env.MULLER_UPLOAD_URL,
    // Someone waits for almost every call; the default is a minute.
    timeout: "8s",
  })
  return client
}
