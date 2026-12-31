import { asc, eq } from "drizzle-orm"

import { getDb } from "../db"
import { taskImages } from "../db/schema"
import { readObject } from "../images/objects"
import { parseImageKey } from "../images/policy"

/** How many prints `get_task` returns as images. */
const MCP_MAX_IMAGES = 5
/** Prints are scaled down to fit this many pixels on their longest side. */
const MCP_MAX_SIDE = 1600
/** Without a resizer, a file bigger than this is not inlined (it would flood the agent's context). */
const MAX_INLINE_BYTES = 3 * 1024 * 1024

type Resizer = (bytes: Uint8Array, side: number) => Promise<Uint8Array>

/** The few calls we make on a `sharp` pipeline. */
type Pipeline = {
  rotate: () => Pipeline
  resize: (options: {
    width: number
    height: number
    fit: "inside"
    withoutEnlargement: boolean
  }) => Pipeline
  toBuffer: () => Promise<Uint8Array>
}
type SharpFactory = (input: Uint8Array, options: { failOn: "none" }) => Pipeline

const isFactory = (value: unknown): value is SharpFactory =>
  typeof value === "function"

let resizer: Promise<Resizer | null> | undefined

/**
 * `sharp` when it is installed (it is an optional dependency and a native
 * library, so the build keeps it external: `--external sharp`), loaded once.
 * Without it prints go out as stored.
 */
function loadResizer(): Promise<Resizer | null> {
  resizer ??= (async () => {
    try {
      const name = "sharp"
      const mod: { default?: unknown } = await import(name)
      const sharp = mod.default
      if (!isFactory(sharp)) return null
      return (bytes, side) =>
        // Honour the camera's orientation, then fit inside side x side.
        sharp(bytes, { failOn: "none" })
          .rotate()
          .resize({
            width: side,
            height: side,
            fit: "inside",
            withoutEnlargement: true,
          })
          .toBuffer()
    } catch {
      return null
    }
  })()
  return resizer
}

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
}

export type McpImage = { type: "image"; data: string; mimeType: string }

/**
 * The first prints of a task as MCP image content, read together and
 * scaled down to MCP_MAX_SIDE when they are larger (and `sharp` is there).
 * What could not be returned is explained in `notes`, never silently dropped.
 */
export async function loadTaskImages(taskId: string): Promise<{
  images: McpImage[]
  notes: string[]
  total: number
}> {
  const rows = await getDb()
    .select({
      key: taskImages.key,
      width: taskImages.width,
      height: taskImages.height,
      bytes: taskImages.bytes,
    })
    .from(taskImages)
    .where(eq(taskImages.taskId, taskId))
    .orderBy(asc(taskImages.position))
  const shown = rows.slice(0, MCP_MAX_IMAGES)
  const resize = shown.some(
    (row) => Math.max(row.width, row.height) > MCP_MAX_SIDE
  )
    ? await loadResizer()
    : null

  const results = await Promise.all(
    shown.map(async (row, index) => {
      const label = `Screenshot ${index + 1} (${row.width}×${row.height})`
      const parsed = parseImageKey(row.key)
      if (!parsed) return { note: `${label}: unreadable key, skipped.` }
      try {
        let bytes = await readObject(row.key)
        if (!bytes) return { note: `${label}: the file is gone, skipped.` }
        let scaled = false
        if (Math.max(row.width, row.height) > MCP_MAX_SIDE && resize) {
          const smaller = await resize(bytes, MCP_MAX_SIDE).catch(() => null)
          if (smaller) {
            bytes = smaller
            scaled = true
          }
        }
        if (bytes.length > MAX_INLINE_BYTES) {
          return {
            note: `${label}: ${(bytes.length / 1024 / 1024).toFixed(1)} MB is too large to send here; ask a person to describe it or open it in the app.`,
          }
        }
        const image: McpImage = {
          type: "image",
          data: Buffer.from(bytes).toString("base64"),
          mimeType: MIME[parsed.extension] ?? "image/png",
        }
        return {
          image,
          note: `${label}${scaled ? `, scaled down to fit ${MCP_MAX_SIDE}px` : ""}: attached below.`,
        }
      } catch (error) {
        console.error("[mcp] could not read a task image", error)
        return { note: `${label}: could not be loaded right now, skipped.` }
      }
    })
  )

  const notes = results.map((result) => result.note)
  if (rows.length > shown.length) {
    notes.push(
      `${rows.length - shown.length} more screenshot(s) are attached to the task in the app.`
    )
  }
  return {
    images: results.flatMap((result) =>
      "image" in result && result.image ? [result.image] : []
    ),
    notes,
    total: rows.length,
  }
}
