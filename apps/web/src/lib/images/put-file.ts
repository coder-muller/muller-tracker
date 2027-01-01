const UPLOAD_ERROR = "Não foi possível enviar o arquivo. Tente novamente."

/**
 * PUTs a blob to a signed URL with real upload progress (`fetch` has none)
 * and a way to cancel: abort the signal and the request stops, rejecting
 * with an AbortError (see `isAbortError`).
 */
export function putFile(
  url: string,
  file: Blob,
  /** Exactly these: they are part of the signature. */
  headers: Record<string, string>,
  onProgress: (progress: number) => void,
  signal: AbortSignal
) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }

    const xhr = new XMLHttpRequest()
    xhr.open("PUT", url)
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value)
    }

    const abort = () => {
      xhr.abort()
    }
    signal.addEventListener("abort", abort, { once: true })

    function settle(finish: () => void) {
      signal.removeEventListener("abort", abort)
      finish()
    }

    xhr.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable) return
      onProgress(Math.round((event.loaded / event.total) * 100))
    })
    xhr.addEventListener("load", () => {
      settle(() => {
        if (xhr.status >= 200 && xhr.status < 300) resolve()
        else reject(new Error(UPLOAD_ERROR))
      })
    })
    xhr.addEventListener("error", () => {
      settle(() => reject(new Error(UPLOAD_ERROR)))
    })
    xhr.addEventListener("abort", () => {
      settle(() => reject(new DOMException("Aborted", "AbortError")))
    })
    xhr.send(file)
  })
}

/** A cancel is not a failure: callers stay quiet about it. */
export function isAbortError(error: unknown) {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError"
}
