import { describe, expect, it } from "bun:test"

import { ApiError } from "@/lib/api"

import { isRetryableUpload } from "./upload-retry"

describe("isRetryableUpload", () => {
  it("retries a dropped connection and a storage hiccup", () => {
    expect(isRetryableUpload(new Error("falhou"))).toBe(true)
    expect(isRetryableUpload(new ApiError("NETWORK", "", 0))).toBe(true)
    expect(
      isRetryableUpload(new ApiError("IMAGE_STORAGE_FAILED", "", 502))
    ).toBe(true)
    expect(isRetryableUpload(new ApiError("IMAGE_NOT_FOUND", "", 404))).toBe(
      true
    )
  })

  it("does not offer a retry for a picture the server refuses", () => {
    for (const code of ["IMAGE_TYPE", "IMAGE_TOO_LARGE", "IMAGE_INVALID"]) {
      expect(isRetryableUpload(new ApiError(code, "", 400))).toBe(false)
    }
    expect(isRetryableUpload(new ApiError("IMAGE_RATE_LIMITED", "", 429))).toBe(
      false
    )
    expect(isRetryableUpload(new ApiError("FORBIDDEN", "", 403))).toBe(false)
    expect(isRetryableUpload(new ApiError("HTTP_401", "", 401))).toBe(false)
  })
})
