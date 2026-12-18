import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { matchPage, MATCH_ORDER, PAGES, pageSlug, titleFor } from "./pages"

const TREE = join(import.meta.dir, "../../routeTree.gen.ts")

// The `fullPaths` union of the generated route tree: every URL the router
// can match (layout-only routes are not in it).
function routePaths() {
  const source = readFileSync(TREE, "utf8")
  const block = /fullPaths:\s*((?:\s*\|\s*'[^']+')+)/.exec(source)?.[1]
  if (!block) throw new Error("fullPaths not found in routeTree.gen.ts")
  const paths = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1])
  // `/settings` and `/settings/` are the same URL.
  return new Set(paths.map((p) => (p.length > 1 ? p.replace(/\/$/, "") : p)))
}

describe("seo pages", () => {
  test("a new route without a page entry would ship with the default title and be indexable", () => {
    const known = new Set(PAGES.map((page) => page.path))
    const missing = [...routePaths()].filter((path) => !known.has(path))
    expect(missing).toEqual([])
  })

  test("a page entry whose route was deleted would keep a dead sitemap or title row", () => {
    const routes = routePaths()
    const stale = PAGES.filter((page) => !routes.has(page.path))
    expect(stale.map((page) => page.path)).toEqual([])
  })

  test("a private page left indexable would show up in search results", () => {
    const indexable = PAGES.filter((page) => page.index).map((p) => p.path)
    expect(indexable.toSorted()).toEqual(["/", "/sign-in", "/sign-up"])
  })

  test("sitemap and indexable pages without a description would share a bad snippet", () => {
    for (const page of PAGES) {
      if (page.sitemap) expect(page.index).toBe(true)
      if (page.index) expect(page.description).toBeTruthy()
    }
  })

  test("slugs colliding would overwrite one page's baked HTML with another's", () => {
    const slugs = PAGES.map((page) => pageSlug(page.path))
    expect(new Set(slugs).size).toBe(slugs.length)
  })

  test("a param route listed before a static one would swallow it", () => {
    expect(matchPage("/invite/abc")?.path).toBe("/invite/$id")
    const last = MATCH_ORDER.findLastIndex((p) => !p.path.includes("$"))
    const first = MATCH_ORDER.findIndex((p) => p.path.includes("$"))
    expect(last).toBeLessThan(first)
  })

  test("a trailing slash or an empty param segment mismatching would 404 a real page", () => {
    expect(matchPage("/sign-in/")?.path).toBe("/sign-in")
    expect(matchPage("/settings/")?.path).toBe("/settings")
    expect(matchPage("/")?.path).toBe("/")
    expect(matchPage("/invite/")).toBeUndefined()
    expect(matchPage("/invite/a/b")).toBeUndefined()
    expect(matchPage("/nope")).toBeUndefined()
  })

  test("a task's tab is named by its code", () => {
    expect(titleFor("/projects/TRA/9")).toBe("TRA-9 · Müller Tracker")
    expect(titleFor("/projects/tra/14/")).toBe("TRA-14 · Müller Tracker")
    // Not a code: the generic title, never "X-y".
    expect(titleFor("/projects/TRA/abc")).toBe("Tarefa · Müller Tracker")
    expect(titleFor("/projects/AB1/3")).toBe("Tarefa · Müller Tracker")
    expect(titleFor("/projects/TRA/1234567890")).toBe("Tarefa · Müller Tracker")
    expect(titleFor("/projects/TRA/0")).toBe("Tarefa · Müller Tracker")
    expect(titleFor("/projects/TRA")).toBe("Tarefas · Müller Tracker")
    expect(titleFor("/nope")).toBe("Página não encontrada · Müller Tracker")
  })
})
