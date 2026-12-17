export type ImageSize = { width: number; height: number }

/** A PNG's IHDR comes first: width and height are the two big-endian words after it. */
function pngSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 24) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

/** A WebP is a RIFF container whose first chunk says how the size is stored. */
function webpSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 30) return null
  const chunk = String.fromCharCode(...bytes.subarray(12, 16))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (chunk === "VP8 ") {
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    }
  }
  if (chunk === "VP8L") {
    const bits = view.getUint32(21, true)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  if (chunk === "VP8X") {
    const word = (at: number) =>
      bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)
    return { width: word(24) + 1, height: word(27) + 1 }
  }
  return null
}

/** Frame markers that carry the size (every SOF except DHT, JPG and DAC). */
function isStartOfFrame(marker: number) {
  return (
    marker >= 0xc0 &&
    marker <= 0xcf &&
    marker !== 0xc4 &&
    marker !== 0xc8 &&
    marker !== 0xcc
  )
}

/** Walks a JPEG's segments until its start-of-frame; null if it is past `bytes`. */
function jpegSize(bytes: Uint8Array): ImageSize | null {
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) {
      at += 1
      continue
    }
    const marker = bytes[at + 1]
    // Padding and stand-alone markers have no length.
    if (
      marker === 0xff ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd8)
    ) {
      at += marker === 0xff ? 1 : 2
      continue
    }
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    if (isStartOfFrame(marker)) {
      return {
        height: (bytes[at + 5] << 8) | bytes[at + 6],
        width: (bytes[at + 7] << 8) | bytes[at + 8],
      }
    }
    at += 2 + length
  }
  return null
}

const isSane = (value: number) => value >= 1 && value <= 65_535

/**
 * The pixel size read from a file's first bytes (all of a PNG or WebP is in
 * the first 30; a JPEG's frame header can sit after a large EXIF block).
 * Null when it cannot be read, or reads as empty or absurd.
 */
export function imageSize(
  bytes: Uint8Array,
  extension: "png" | "jpg" | "webp"
): ImageSize | null {
  const size =
    extension === "png"
      ? pngSize(bytes)
      : extension === "webp"
        ? webpSize(bytes)
        : jpegSize(bytes)
  if (!size) return null
  return isSane(size.width) && isSane(size.height) ? size : null
}
