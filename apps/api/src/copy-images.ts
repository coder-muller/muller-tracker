/**
 * Copies to Müller Upload the images that are still only in the old R2 bucket,
 * and deletes nothing from there. Safe to run at any time, next to the app: it
 * finds again what an earlier run left undone.
 *   bun dist/copy-images.js
 */
import { and, eq, inArray, like } from "drizzle-orm"
import { UploadError } from "muller-upload"

import { getDb } from "./db"
import { storedFiles } from "./db/schema"
import { bringOver, keepObject, moveObject } from "./images/objects"
import { parseImageKey } from "./images/policy"
import { oldBucket } from "./images/r2"
import { IMAGE_COLUMNS } from "./images/references"
import { uploads } from "./images/upload"

/** Each image takes 3 of the 600 calls a minute the live app shares with this. */
const IMAGE_TAKES_MS = 400
/** This many in a row is a storage that is down or refuses us, not the files. */
const MAX_FAILURES_IN_A_ROW = 5

const PANEL = "https://upload.muller.sh"
const NEW_KEY = `crie uma chave com acesso total em ${PANEL} e troque MULLER_UPLOAD_KEY`

/** What fails for every file alike, and what to do about it. */
const STOPS: Record<string, string> = {
  STORAGE_LIMIT: `falta espaço no Müller Upload; aumente o limite da organização em ${PANEL}/admin`,
  STORAGE_SETTLING: "o Müller Upload pediu uma pausa; espere alguns minutos",
  UPLOADS_BLOCKED: `os envios estão bloqueados; libere a organização em ${PANEL}/admin`,
  ORGANIZATION_SUSPENDED: `a organização está suspensa; reative-a em ${PANEL}/admin`,
  INVALID_KEY: `a chave do Müller Upload não vale; ${NEW_KEY}`,
  KEY_EXPIRED: `a chave do Müller Upload venceu; ${NEW_KEY}`,
  SENDER_REMOVED: `a chave do Müller Upload foi revogada; ${NEW_KEY}`,
  KEY_CANNOT_DO_THIS: `a chave do Müller Upload só envia; ${NEW_KEY}`,
}

type Column = (typeof IMAGE_COLUMNS)[number]
type Outcome = "copied" | "stored" | "missing" | "gone"

const isStored = async (key: string) =>
  (await getDb().$count(storedFiles, eq(storedFiles.key, key))) > 0

async function copy(
  { id, value, before }: Column,
  ownerId: string,
  key: string
): Promise<Outcome> {
  const db = getDb()
  const pointsAtIt = and(eq(id, ownerId), eq(value, `${before}${key}`))
  const tmpKey = `tmp/copy/${crypto.randomUUID()}`
  if (!(await bringOver(key, tmpKey))) {
    if (await isStored(key)) return "stored"
    return (await db.$count(value.table, pointsAtIt)) > 0 ? "missing" : "gone"
  }
  if (!(await keepObject(tmpKey))) throw new Error("the sent file is gone")

  return db.transaction(async (tx) => {
    // The lock whoever replaces or deletes the image takes: after it, the
    // image is still the one in use or there is nothing to register. What was
    // sent for nothing goes with the sweep.
    const [owner] = await tx
      .select({ id })
      .from(value.table)
      .where(pointsAtIt)
      .for("update")
    if (!owner) return "gone"
    const [theirs] = await tx
      .select({ key: storedFiles.key })
      .from(storedFiles)
      .where(eq(storedFiles.key, key))
    if (theirs) return "stored"
    await moveObject(tx, tmpKey, key)
    return "copied"
  })
}

export async function copyOldImages() {
  const result = { copied: 0, stored: 0, missing: 0, failed: 0, gone: 0 }
  const stop = (why: string) => {
    console.error(`[copy] parou: ${why}. Depois, rode a cópia de novo.`)
    return { ...result, stopped: true }
  }
  let failuresInARow = 0

  try {
    const { bucket } = await uploads().bucket()
    if (bucket.visibility !== "private") {
      return stop(
        "o bucket do Müller Upload é público e as imagens são privadas; use a chave de um bucket privado"
      )
    }
  } catch (error) {
    const code = error instanceof UploadError ? error.code : ""
    return stop(STOPS[code] ?? `o Müller Upload não respondeu (${code})`)
  }

  /* oxlint-disable eslint/no-await-in-loop -- one at a time: the app shares this memory */
  for (const column of IMAGE_COLUMNS) {
    const { label, id, value, before } = column
    const rows = await getDb()
      .select({ id, value })
      .from(value.table)
      .where(like(value, `${before}%`))
    const images = rows.flatMap((row) => {
      const key = String(row.value).slice(before.length)
      return parseImageKey(key) ? [{ id: row.id, key }] : []
    })
    const stored = await getDb()
      .select({ key: storedFiles.key })
      .from(storedFiles)
      .where(
        inArray(
          storedFiles.key,
          images.map((image) => image.key)
        )
      )
    const storedKeys = new Set(stored.map((row) => row.key))

    for (const image of images) {
      if (storedKeys.has(image.key)) {
        result.stored += 1
        continue
      }
      const pace = Bun.sleep(IMAGE_TAKES_MS)
      try {
        const outcome = await copy(column, image.id, image.key)
        result[outcome] += 1
        failuresInARow = 0
        if (outcome === "missing") {
          console.warn(`[copy] ${label} ${image.id}: não está no R2`)
        }
      } catch (error) {
        const code = error instanceof UploadError ? error.code : ""
        if (STOPS[code]) return stop(STOPS[code])
        result.failed += 1
        failuresInARow += 1
        const reason = error instanceof Error ? error.message : "erro"
        console.error(`[copy] ${label} ${image.id}: ${code} ${reason}`)
        if (failuresInARow === MAX_FAILURES_IN_A_ROW) {
          return stop(
            `${MAX_FAILURES_IN_A_ROW} imagens seguidas falharam; veja os erros acima`
          )
        }
      }
      await pace
    }
  }
  /* oxlint-enable eslint/no-await-in-loop */
  return { ...result, stopped: false }
}

async function main() {
  if (!oldBucket()) {
    console.info("[copy] sem R2 configurado: nada a copiar")
    return 0
  }
  const { copied, stored, missing, failed, stopped } = await copyOldImages()
  console.info(
    `[copy] ${stopped ? "incompleta" : "fim"}: ${copied} copiadas, ${stored} já no Müller Upload, ${missing} ausentes do R2, ${failed} com falha`
  )
  return failed > 0 || stopped ? 1 : 0
}

if (import.meta.main) {
  let code = 1
  try {
    code = await main()
  } catch (error) {
    console.error("[copy] parou antes do fim:", error)
  }
  // The open connections would hold the process for a while.
  process.exit(code)
}
