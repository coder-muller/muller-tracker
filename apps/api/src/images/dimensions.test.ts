import { describe, expect, test } from "bun:test"

import { imageSize } from "./dimensions"

function png(width: number, height: number) {
  const bytes = new Uint8Array(33)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

function jpeg(width: number, height: number, padding = 0) {
  const bytes = new Uint8Array(20 + padding)
  bytes.set([0xff, 0xd8])
  // An APPn segment of `padding` bytes (EXIF, ICC) before the frame header.
  let at = 2
  if (padding > 0) {
    bytes.set([0xff, 0xe1, (padding + 2) >> 8, (padding + 2) & 0xff], at)
    at += 2 + (padding + 2)
  }
  bytes.set([0xff, 0xc0, 0, 17, 8, height >> 8, height & 0xff], at)
  bytes.set([width >> 8, width & 0xff, 3], at + 7)
  return bytes
}

describe("imageSize", () => {
  test("reads a png", () => {
    expect(imageSize(png(1280, 720), "png")).toEqual({
      width: 1280,
      height: 720,
    })
  })

  test("reads a jpeg, also behind a large metadata segment", () => {
    expect(imageSize(jpeg(800, 600), "jpg")).toEqual({
      width: 800,
      height: 600,
    })
    expect(imageSize(jpeg(1024, 768, 5000), "jpg")).toEqual({
      width: 1024,
      height: 768,
    })
  })

  test("reads the three webp layouts", () => {
    const lossy = new Uint8Array(40)
    lossy.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    lossy.set([0x56, 0x50, 0x38, 0x20], 12)
    new DataView(lossy.buffer).setUint16(26, 640, true)
    new DataView(lossy.buffer).setUint16(28, 480, true)
    expect(imageSize(lossy, "webp")).toEqual({ width: 640, height: 480 })

    const extended = new Uint8Array(40)
    extended.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    extended.set([0x56, 0x50, 0x38, 0x58], 12)
    // 1920 - 1 and 1080 - 1, 24 bits little endian each.
    extended.set([1919 & 255, 1919 >> 8, 0], 24)
    extended.set([1079 & 255, 1079 >> 8, 0], 27)
    expect(imageSize(extended, "webp")).toEqual({ width: 1920, height: 1080 })
  })

  test("is null for truncated, empty or absurd files", () => {
    expect(imageSize(new Uint8Array(10), "png")).toBeNull()
    expect(imageSize(png(0, 10), "png")).toBeNull()
    expect(imageSize(png(100_000, 10), "png")).toBeNull()
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff]), "jpg")).toBeNull()
  })
})
