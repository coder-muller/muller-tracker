import { describe, expect, test } from "bun:test"

import { checkUserImage, isValidImageUrl } from "./image-url"

describe("isValidImageUrl", () => {
  test("accepts only short https URLs", () => {
    expect(isValidImageUrl("https://example.com/a.png")).toBe(true)
    expect(isValidImageUrl("http://example.com/a.png")).toBe(false)
    expect(isValidImageUrl("javascript:alert(1)")).toBe(false)
    expect(isValidImageUrl("data:image/png;base64,AAAA")).toBe(false)
    expect(isValidImageUrl(`https://e.com/${"a".repeat(3000)}`)).toBe(false)
  })
})

describe("checkUserImage", () => {
  test("leaves absent, null and https values as they are", () => {
    expect(checkUserImage({ name: "A" })).toBeUndefined()
    expect(checkUserImage({ image: undefined })).toBeUndefined()
    expect(checkUserImage({ image: null })).toBeUndefined()
    expect(checkUserImage({ image: "https://e.com/a.png" })).toBeUndefined()
  })

  test("stores an empty string as null", () => {
    expect(checkUserImage({ name: "A", image: "" })).toEqual({
      data: { name: "A", image: null },
    })
  })

  test("rejects anything else with INVALID_IMAGE", () => {
    for (const image of [
      "http://e.com/a.png",
      "data:image/png;base64,AAAA",
      "not a url",
      42,
      `https://e.com/${"a".repeat(3000)}`,
    ]) {
      expect(() => checkUserImage({ image })).toThrow(
        expect.objectContaining({
          body: expect.objectContaining({ code: "INVALID_IMAGE" }),
        })
      )
    }
  })
})
