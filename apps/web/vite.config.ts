import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { extname, join, resolve } from "node:path"
import { brotliCompressSync, constants, gzipSync } from "node:zlib"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

import {
  DEFAULT_DESCRIPTION,
  MATCH_ORDER,
  NOT_FOUND_TITLE,
  PAGES,
  pageSlug,
  SITE_URL,
  type Page,
} from "./src/lib/seo/pages.ts"

const COMPRESSIBLE = new Set([
  ".js",
  ".css",
  ".html",
  ".svg",
  ".json",
  ".webmanifest",
  ".txt",
  ".xml",
])
const MIN_SIZE = 1024

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else if (entry.isFile()) yield path
  }
}

// Writes <file>.br and <file>.gz next to every compressible build output so the
// API server can serve them by Accept-Encoding with no per-request CPU cost.
function precompress(): Plugin {
  let outDir = "dist"
  return {
    name: "precompress",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      for (const file of walk(outDir)) {
        if (!COMPRESSIBLE.has(extname(file))) continue
        if (statSync(file).size < MIN_SIZE) continue
        const source = readFileSync(file)
        const br = brotliCompressSync(source, {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: 11,
            [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
          },
        })
        const gz = gzipSync(source, { level: 9 })
        if (br.length < source.length) writeFileSync(`${file}.br`, br)
        if (gz.length < source.length) writeFileSync(`${file}.gz`, gz)
      }
    },
  }
}

const FIRST_PAINT_FONT = /(^|\/)funnel-sans-latin-wght-normal-[\w-]+\.woff2$/

// Every page paints with the latin Funnel Sans file, which would otherwise
// wait for the stylesheet to be parsed: preload it from index.html.
function preloadFont(): Plugin {
  return {
    name: "preload-font",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, context) {
        const font = Object.keys(context.bundle ?? {}).find((name) =>
          FIRST_PAINT_FONT.test(name)
        )
        if (!font) return []
        return [
          {
            tag: "link",
            attrs: {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              crossorigin: "",
              href: `/${font}`,
            },
            injectTo: "head",
          },
        ]
      },
    },
  }
}

const NOT_FOUND_PATH = "/404"

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

// Swaps one tag of the base head for another; a missing tag fails the build
// instead of shipping a page that silently keeps the generic text.
function replaceTag(html: string, pattern: RegExp, tag: string) {
  if (!pattern.test(html)) throw new Error(`seo-pages: ${pattern} not found`)
  return html.replace(pattern, () => tag)
}

const metaTag = (key: "name" | "property", name: string) =>
  new RegExp(`<meta\\s+${key}="${name}"[^>]*>`)

function bakeHead(
  base: string,
  page: Pick<Page, "path" | "title" | "index"> & { description?: string }
) {
  const title = escapeHtml(page.title)
  const description = escapeHtml(page.description ?? DEFAULT_DESCRIPTION)
  const url = escapeHtml(`${SITE_URL}${page.path}`)
  const swap = (
    html: string,
    key: "name" | "property",
    name: string,
    value: string
  ) =>
    replaceTag(
      html,
      metaTag(key, name),
      `<meta ${key}="${name}" content="${value}" />`
    )

  let html = replaceTag(
    base,
    /<title>[^<]*<\/title>/,
    `<title>${title}</title>`
  )
  html = swap(html, "name", "description", description)
  html = swap(html, "property", "og:title", title)
  html = swap(html, "property", "og:description", description)
  html = swap(html, "name", "twitter:title", title)
  html = swap(html, "name", "twitter:description", description)

  // Only pages with a fixed URL get one: a param route has no single address
  // and the 404 page has none at all.
  const fixed = !page.path.includes("$") && page.path !== NOT_FOUND_PATH
  const extra = [
    fixed ? `<meta property="og:url" content="${url}" />` : null,
    page.index && fixed ? `<link rel="canonical" href="${url}" />` : null,
    page.index ? null : `<meta name="robots" content="noindex" />`,
  ]
    .filter(Boolean)
    .map((tag) => `    ${tag}\n`)
    .join("")
  return html.replace(/ *<\/head>/, () => `${extra}  </head>`)
}

// Link scrapers (WhatsApp, Slack, Telegram) and many crawlers do not run JS,
// so each page's title, description, canonical and noindex must already be in
// the HTML the server sends. This writes one baked copy of the entry per page
// into dist/_pages (the API picks it by path, see _pages/manifest.json), plus
// a 404 page, robots.txt and sitemap.xml. Runs before precompress.
function seoPages(): Plugin {
  let outDir = "dist"
  return {
    name: "seo-pages",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    writeBundle() {
      const index = readFileSync(join(outDir, "index.html"), "utf8")
      const dir = join(outDir, "_pages")
      mkdirSync(dir, { recursive: true })

      const write = (slug: string, page: Parameters<typeof bakeHead>[1]) => {
        writeFileSync(join(dir, `${slug}.html`), bakeHead(index, page))
        return `${slug}.html`
      }

      // In matching order (static paths before param ones) so the server can
      // take the first hit.
      const manifest = MATCH_ORDER.map((page) => ({
        path: page.path,
        file: write(pageSlug(page.path), page),
        index: page.index,
      }))
      write("404", {
        path: NOT_FOUND_PATH,
        title: NOT_FOUND_TITLE,
        index: false,
      })
      writeFileSync(
        join(dir, "manifest.json"),
        JSON.stringify(manifest, null, 2) + "\n"
      )

      // The private pages stay crawlable on purpose: a crawler that cannot
      // fetch them never sees their noindex.
      writeFileSync(
        join(outDir, "robots.txt"),
        `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`
      )
      const urls = PAGES.filter((page) => page.sitemap).map(
        (page) =>
          `  <url><loc>${escapeHtml(SITE_URL + page.path)}</loc></url>\n`
      )
      writeFileSync(
        join(outDir, "sitemap.xml"),
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("")}</urlset>\n`
      )
    },
  }
}

// Same-origin API access: the browser only talks to the Vite origin, so the
// Host header is preserved (changeOrigin: false) for auth/OAuth later on.
const proxy = {
  "/api": { target: "http://localhost:3000", changeOrigin: false },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    // Before react(): it generates src/routeTree.gen.ts and splits each route.
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    preloadFont(),
    seoPages(),
    precompress(),
  ],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  server: { proxy },
  preview: { proxy },
})
