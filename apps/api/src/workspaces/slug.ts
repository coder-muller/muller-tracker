import { eq, inArray } from "drizzle-orm"

import { getDb } from "../db"
import { workspaces } from "../db/schema"

const SLUG_MAX_LENGTH = 48
const SLUG_SUFFIXES = ["hq", "app", "team", "cloud"]
const NUMBERED_CANDIDATES = 98

/** Lowercase ascii words joined by dashes; accents are folded, not dropped. */
export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/\p{Mn}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replaceAll(/-+$/g, "")
}

/**
 * The slugs to try for a name, in order: the plain one, a few readable
 * suffixes, then numbers. One query checks them all.
 */
export function slugCandidates(name: string): string[] {
  const base = slugify(name) || "workspace"
  return [
    base,
    ...SLUG_SUFFIXES.map((suffix) => `${base}-${suffix}`),
    ...Array.from(
      { length: NUMBERED_CANDIDATES },
      (_, index) => `${base}-${index + 2}`
    ),
  ]
}

/** First candidate not in `taken`, or a time-based one when all are taken. */
export function pickSlug(name: string, taken: ReadonlySet<string>): string {
  const candidates = slugCandidates(name)
  return (
    candidates.find((candidate) => !taken.has(candidate)) ??
    `${candidates[0]}-${Date.now().toString(36)}`
  )
}

async function generateUniqueSlug(name: string): Promise<string> {
  const rows = await getDb()
    .select({ slug: workspaces.slug })
    .from(workspaces)
    .where(inArray(workspaces.slug, slugCandidates(name)))

  return pickSlug(name, new Set(rows.map((row) => row.slug)))
}

const SLUG_ATTEMPTS = 3

/** The slug each create request was given, so a failure can be explained. */
const assigned = new WeakMap<Request, string>()

/** Like `generateUniqueSlug`, remembering the slug for the request. */
export async function assignSlug(request: Request | undefined, name: string) {
  const slug = await generateUniqueSlug(name)
  if (request) assigned.set(request, slug)
  return slug
}

function assignedSlug(request: Request) {
  return assigned.get(request)
}

async function slugExists(slug: string) {
  const [row] = await getDb()
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.slug, slug))
    .limit(1)
  return row !== undefined
}

/**
 * Two creations of the same name can pick the same free slug; the unique
 * index lets one win and the other fails inside better-auth as a 500. When a
 * failed attempt's slug now belongs to someone else, the request is simply
 * run again (a fresh slug is picked), instead of surfacing the 500. Any other
 * failure is returned as is.
 */
export async function retryOnSlugConflict({
  attempt,
  slugOf = assignedSlug,
  isTaken = slugExists,
  attempts = SLUG_ATTEMPTS,
}: {
  attempt: () => { request: Request; run: () => Promise<Response> }
  slugOf?: (request: Request) => string | undefined
  isTaken?: (slug: string) => Promise<boolean>
  attempts?: number
}): Promise<Response> {
  for (let tried = 1; ; tried++) {
    const { request, run } = attempt()
    // oxlint-disable-next-line eslint/no-await-in-loop -- each try depends on the last
    const response = await run()
    if (response.status < 500 || tried >= attempts) return response

    const slug = slugOf(request)
    // oxlint-disable-next-line eslint/no-await-in-loop -- each try depends on the last
    if (!slug || !(await isTaken(slug))) return response
  }
}
