import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { extname, join, resolve } from "node:path"
import { brotliCompressSync, constants, gzipSync } from "node:zlib"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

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
