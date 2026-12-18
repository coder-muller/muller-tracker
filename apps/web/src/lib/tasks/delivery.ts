import { isRecord } from "@/lib/is-record"
import { createStore, readJson, useStore, writeJson } from "@/lib/tasks/store"
import type { TaskStatus } from "@/lib/tasks/shared"

/** "1ª entrega", "2ª entrega": the round as the card's pill and the earlier rows say it. */
export function roundLabel(round: number) {
  return `${round}ª entrega`
}

/** "1 mudança", "4 mudanças". */
export function changesLabel(count: number) {
  return `${count} ${count === 1 ? "mudança" : "mudanças"}`
}

/** "1 imagem", "5 imagens". */
export function imagesLabel(count: number) {
  return `${count} ${count === 1 ? "imagem" : "imagens"}`
}

const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])\s+\S/

/**
 * How many changes a summary lists: its Markdown list items (outside code
 * fences). A summary written as prose counts as one.
 */
export function countChanges(summary: string) {
  let fenced = false
  let items = 0
  for (const line of summary.split("\n")) {
    if (/^ {0,3}(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (!fenced && LIST_ITEM.test(line)) items += 1
  }
  return Math.max(items, 1)
}

/** The summary on the right of the header: "4 mudanças, 5 imagens". */
export function deliverySummary(summary: string, images: number) {
  const changes = changesLabel(countChanges(summary))
  return images > 0 ? `${changes}, ${imagesLabel(images)}` : changes
}

/** Open while somebody still has to review it; closed once it is decided. */
export function defaultOpen(status: TaskStatus) {
  return status === "review"
}

const DAY = 24 * 60 * 60 * 1000

const clock = (date: Date) =>
  date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })

const midnight = (value: Date) =>
  new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()

/**
 * When an earlier round was handed in: "hoje 09:12", "ontem 18:40", or the
 * date. Calendar days in the viewer's time zone, not 24-hour spans.
 */
export function roundDate(iso: string, now = new Date()) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  const days = Math.round((midnight(now) - midnight(date)) / DAY)
  if (days === 0) return `hoje ${clock(date)}`
  if (days === 1) return `ontem ${clock(date)}`
  return `${date.toLocaleDateString("pt-BR", { day: "numeric", month: "short" })} ${clock(date)}`
}

/** "há 12 min" and "ontem" read after "entregou para revisão,"; a date needs "em". */
export function deliveredWhen(relative: string) {
  return /^(há|agora|ontem)/.test(relative) || relative === ""
    ? relative
    : `em ${relative}`
}

// ---------------------------------------------------------------------------
// What the person chose, kept in this browser
// ---------------------------------------------------------------------------

/** deliveryId -> opened (true) or closed (false) by hand. */
const OPEN_KEY = "mt:delivery-open"
const OPEN_MAX = 200

function readOpen(): Record<string, boolean> {
  const value = readJson(OPEN_KEY)
  if (!isRecord(value)) return {}
  const chosen: Record<string, boolean> = {}
  for (const [id, open] of Object.entries(value)) {
    if (typeof open === "boolean") chosen[id] = open
  }
  return chosen
}

const openStore = createStore<Record<string, boolean>>(readOpen())

/** What the person chose for this delivery, or undefined while they have not. */
export function useChosenOpen(deliveryId: string): boolean | undefined {
  return useStore(openStore)[deliveryId]
}

export function chooseOpen(deliveryId: string, open: boolean) {
  const next = { ...openStore.get(), [deliveryId]: open }
  const ids = Object.keys(next)
  // Oldest choices go first: ids are UUIDv7, so id order is time order.
  for (const id of ids
    .toSorted()
    .slice(0, Math.max(0, ids.length - OPEN_MAX))) {
    delete next[id]
  }
  openStore.set(next)
  writeJson(OPEN_KEY, next)
}
