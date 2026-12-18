/**
 * The list's search: what a typed query matches, and where, so the rows can
 * mark it. Accents and case never matter; in a task code, neither do spaces
 * and hyphens, so "tra 5", "tra5" and "TRA-5" are the same query.
 */

const MARKS = /\p{M}/gu
const LEADING_MARKS = /^\p{M}+/u
const CODE_SEPARATORS = /[\s-]/u

/** Lowercase, without accents ("Ação" → "acao"). */
export function fold(text: string): string {
  return text.normalize("NFD").replace(MARKS, "").toLowerCase()
}

/** A task code as it is compared: folded, with no spaces or hyphens. */
function foldCode(text: string): string {
  let out = ""
  for (const char of fold(text)) if (!CODE_SEPARATORS.test(char)) out += char
  return out
}

/** A query prepared once, so filtering thousands of rows folds it once. */
export type Query = { title: string; code: string }

/** What the person typed, ready to match; null when there is nothing to match. */
export function compileQuery(raw: string): Query | null {
  const title = fold(raw.trim())
  if (!title) return null
  const code = foldCode(raw)
  return { title, code }
}

/** Whether a task answers to the query by its title or its code. */
export function matchesQuery(
  title: string,
  code: string,
  query: Query | null
): boolean {
  if (!query) return true
  if (fold(title).includes(query.title)) return true
  return query.code !== "" && foldCode(code).includes(query.code)
}

/** A stretch of the original text: start (included) to end (excluded). */
export type Range = readonly [start: number, end: number]

type Folded = {
  text: string
  /** For each folded character, where it starts and ends in the original. */
  starts: number[]
  ends: number[]
}

/** The folded text with a map back to the original, character by character. */
function foldWithMap(text: string, code: boolean): Folded {
  const folded: Folded = { text: "", starts: [], ends: [] }
  let index = 0
  for (const char of text) {
    const end = index + char.length
    for (const unit of fold(char)) {
      if (code && CODE_SEPARATORS.test(unit)) continue
      folded.text += unit
      for (let i = 0; i < unit.length; i++) {
        folded.starts.push(index)
        folded.ends.push(end)
      }
    }
    index = end
  }
  return folded
}

/**
 * Where the query first matches inside `text`, as a range of the original
 * string, or null. `code` reads the text as a task code (spaces and hyphens
 * are ignored on both sides).
 */
export function findMatch(
  text: string,
  query: string,
  code = false
): Range | null {
  const wanted = code ? foldCode(query) : fold(query.trim())
  if (!wanted) return null
  const folded = foldWithMap(text, code)
  const at = folded.text.indexOf(wanted)
  if (at < 0) return null
  const start = folded.starts[at]
  let end = folded.ends[at + wanted.length - 1]
  if (start === undefined || end === undefined) return null
  // An accent that follows its letter as a separate mark stays with it.
  end += LEADING_MARKS.exec(text.slice(end))?.[0].length ?? 0
  return [start, end]
}
