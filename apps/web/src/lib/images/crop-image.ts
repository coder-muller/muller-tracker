import {
  IMAGE_CONTENT_TYPES,
  IMAGE_MAX_BYTES,
  IMAGE_SIZE_PX,
} from "api/images-shared"

/** What the crop is exported as; JPEG is the fallback where WebP cannot encode. */
type ImageExportType = (typeof IMAGE_CONTENT_TYPES)[number]

/** Files bigger than this are refused before anything is decoded. */
const IMAGE_INPUT_MAX_BYTES = 20 * 1024 * 1024
export const CROP_ZOOM_MIN = 1
export const CROP_ZOOM_MAX = 3
/** What the file picker offers; HEIC only decodes where the browser can. */
export const IMAGE_INPUT_ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,image/heif"

const OPEN_ERROR =
  "Não foi possível abrir esta imagem. Envie JPEG, PNG ou WebP."

export class ImageError extends Error {}

/** A decoded image kept alive while the crop dialog is open. */
export type ImageSource = {
  image: HTMLImageElement
  /** Oriented size: phone photos are already upright. */
  width: number
  height: number
  /** Object URL the dialog previews; release it with `disposeImageSource`. */
  url: string
}

/**
 * The crop in stage units: the stage (the square the circle sits in) is 1x1,
 * the image is scaled to cover it, then multiplied by `zoom`. `x` and `y` move
 * the image's center away from the stage's center, also in stage units, so the
 * same state renders at any stage size, and at the 512px export.
 */
export type ImageCrop = { zoom: number; x: number; y: number }

export const INITIAL_IMAGE_CROP: ImageCrop = { zoom: 1, x: 0, y: 0 }

/** The image's size in stage units for a given zoom. */
export function getImageStageSize(
  source: Pick<ImageSource, "width" | "height">,
  zoom: number
) {
  const scale = Math.max(1 / source.width, 1 / source.height) * zoom

  return { width: source.width * scale, height: source.height * scale }
}

/** Keeps the image covering the whole stage, so no empty corner shows. */
export function clampImageCrop(
  source: Pick<ImageSource, "width" | "height">,
  crop: ImageCrop
): ImageCrop {
  const zoom = Math.min(CROP_ZOOM_MAX, Math.max(CROP_ZOOM_MIN, crop.zoom))
  const size = getImageStageSize(source, zoom)
  const maxX = (size.width - 1) / 2
  const maxY = (size.height - 1) / 2

  return {
    zoom,
    x: Math.min(maxX, Math.max(-maxX, crop.x)),
    y: Math.min(maxY, Math.max(-maxY, crop.y)),
  }
}

export async function loadImageSource(file: File): Promise<ImageSource> {
  if (file.size > IMAGE_INPUT_MAX_BYTES) {
    throw new ImageError("A imagem é grande demais. Use uma de até 20 MB.")
  }

  if (file.type && !file.type.startsWith("image/")) {
    throw new ImageError(OPEN_ERROR)
  }

  const url = URL.createObjectURL(file)
  const image = new Image()
  image.src = url

  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new ImageError(OPEN_ERROR)
  }

  if (!image.naturalWidth || !image.naturalHeight) {
    URL.revokeObjectURL(url)
    throw new ImageError(OPEN_ERROR)
  }

  return {
    image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    url,
  }
}

export function disposeImageSource(source: ImageSource) {
  URL.revokeObjectURL(source.url)
}

function encode(
  source: ImageSource,
  crop: ImageCrop,
  type: ImageExportType,
  quality: number
) {
  const canvas = document.createElement("canvas")
  canvas.width = IMAGE_SIZE_PX
  canvas.height = IMAGE_SIZE_PX
  const context = canvas.getContext("2d")

  if (!context) {
    throw new ImageError(OPEN_ERROR)
  }

  // JPEG has no alpha; a transparent PNG would turn black.
  if (type === "image/jpeg") {
    context.fillStyle = "#fff"
    context.fillRect(0, 0, IMAGE_SIZE_PX, IMAGE_SIZE_PX)
  }

  context.imageSmoothingQuality = "high"

  const size = getImageStageSize(source, crop.zoom)
  const width = size.width * IMAGE_SIZE_PX
  const height = size.height * IMAGE_SIZE_PX

  context.drawImage(
    source.image,
    (IMAGE_SIZE_PX - width) / 2 + crop.x * IMAGE_SIZE_PX,
    (IMAGE_SIZE_PX - height) / 2 + crop.y * IMAGE_SIZE_PX,
    width,
    height
  )

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, type, quality)
  })
}

/**
 * Renders the crop into a 512px square WebP (JPEG where the browser cannot
 * encode WebP). Re-encoding drops EXIF, GPS included, on purpose.
 */
export async function exportImageBlob(
  source: ImageSource,
  rawCrop: ImageCrop
): Promise<Blob> {
  const crop = clampImageCrop(source, rawCrop)
  let blob = await encode(source, crop, "image/webp", 0.85)
  let type: ImageExportType = "image/webp"

  if (!blob || blob.type !== "image/webp") {
    type = "image/jpeg"
    blob = await encode(source, crop, type, 0.85)
  }

  if (blob && blob.size > IMAGE_MAX_BYTES) {
    blob = (await encode(source, crop, type, 0.6)) ?? blob
  }

  if (!blob || blob.size > IMAGE_MAX_BYTES) {
    throw new ImageError(
      "Não foi possível preparar a imagem. Tente outra foto."
    )
  }

  return blob
}
