import { describe, expect, test } from "bun:test"

import { isUploadedImage } from "./shared"

describe("isUploadedImage", () => {
  test("is true only for our own paths", () => {
    expect(isUploadedImage("/api/images/users/u/avatar/x.webp")).toBe(true)
    expect(isUploadedImage("https://example.com/a.png")).toBe(false)
    expect(isUploadedImage(null)).toBe(false)
  })
})
