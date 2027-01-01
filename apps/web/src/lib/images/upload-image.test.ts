import { describe, expect, it } from "bun:test"

import { isApiError } from "@/lib/api"
import { isAbortError } from "@/lib/images/put-file"

import { uploadImage, type UploadRoutes } from "./upload-image"

function routes() {
  const calls: string[] = []
  const value: UploadRoutes = {
    createUrl: () => {
      calls.push("createUrl")
      return Promise.resolve({
        url: "https://r2.invalid/x",
        headers: {},
        key: "tmp/x",
      })
    },
    finalize: () => {
      calls.push("finalize")
      return Promise.resolve({ image: "/api/images/x", previousKey: null })
    },
  }
  return { calls, routes: value }
}

const noop = () => undefined

describe("uploadImage", () => {
  it("refuses anything but WebP and JPEG before calling the server", async () => {
    const { calls, routes: value } = routes()
    const failure = await uploadImage(
      new Blob(["x"], { type: "image/png" }),
      value,
      { onProgress: noop, signal: new AbortController().signal }
    ).catch((error: unknown) => error)

    expect(isApiError(failure) && failure.code).toBe("IMAGE_TYPE")
    expect(calls).toEqual([])
  })

  it("stops quietly when aborted before the first call", async () => {
    const { calls, routes: value } = routes()
    const controller = new AbortController()
    controller.abort()

    const failure = await uploadImage(
      new Blob(["x"], { type: "image/webp" }),
      value,
      { onProgress: noop, signal: controller.signal }
    ).catch((error: unknown) => error)

    expect(isAbortError(failure)).toBe(true)
    expect(calls).toEqual([])
  })

  it("stops between the signed URL and the PUT", async () => {
    const { calls, routes: value } = routes()
    const controller = new AbortController()
    const slow: UploadRoutes = {
      ...value,
      createUrl: async (body) => {
        const result = await value.createUrl(body)
        controller.abort()
        return result
      },
    }

    const failure = await uploadImage(
      new Blob(["x"], { type: "image/jpeg" }),
      slow,
      { onProgress: noop, signal: controller.signal }
    ).catch((error: unknown) => error)

    expect(isAbortError(failure)).toBe(true)
    expect(calls).toEqual(["createUrl"])
  })
})
