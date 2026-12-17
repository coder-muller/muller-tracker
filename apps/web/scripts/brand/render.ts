/**
 * Renders the app icons in `public/` from the HTML below, with headless
 * Chrome. The PNGs are committed: the build never needs Chrome, and the images
 * only change when this file does.
 *
 *   bun apps/web/scripts/brand/render.ts
 *
 * Set CHROME to the browser binary when it is not in the macOS default place.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const web = resolve(import.meta.dirname, "../..")
const publicDir = join(web, "public")
const chrome =
  process.env.CHROME ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

/** The theme's ink (globals.css, light). */
const INK = "oklch(0.205 0 0)"

/** The "Recorte" mark (components/logo.tsx): the task card cut on the diagonal. */
const mark = (fill: string) => `
<svg viewBox="6 6 52 52" xmlns="http://www.w3.org/2000/svg">
  <mask id="cut" maskUnits="userSpaceOnUse" x="6" y="6" width="52" height="52">
    <rect x="6" y="6" width="52" height="52" fill="#fff" />
    <g transform="rotate(-45 32 32)">
      <rect x="-18" y="33.25" width="60" height="5.5" rx="2.75" fill="#000" />
    </g>
  </mask>
  <rect x="6" y="6" width="52" height="52" rx="15" fill="${fill}" mask="url(#cut)" />
</svg>`

const page = (width: number, height: number, style: string, body: string) => `
<!doctype html>
<html><head><meta charset="utf-8"><style>
* { margin: 0; box-sizing: border-box; }
html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
${style}
</style></head><body>${body}</body></html>`

/**
 * An app icon: the white mark on ink. `rounded` draws the squircle corner of
 * the favicon; home screens that mask icons themselves (iOS, maskable) get a
 * full-bleed square. `scale` is the card's share of the icon's width.
 */
const icon = (size: number, scale: number, rounded: boolean) =>
  page(
    size,
    size,
    `
body { background: ${rounded ? "transparent" : INK}; display: grid; place-items: center; }
.tile { width: ${size}px; height: ${size}px; background: ${INK}; border-radius: ${rounded ? "22.37%" : "0"}; display: grid; place-items: center; }
.tile svg { width: ${size * scale}px; height: ${size * scale}px; display: block; }
`,
    `<div class="tile">${mark("#ffffff")}</div>`
  )

// The favicon's card fills 52% of its tile; masked icons keep it well inside
// the 80% safe zone.
const targets: { file: string; width: number; height: number; html: string }[] =
  [
    {
      file: "apple-touch-icon.png",
      width: 180,
      height: 180,
      html: icon(180, 0.47, false),
    },
    {
      file: "icon-192.png",
      width: 192,
      height: 192,
      html: icon(192, 0.52, true),
    },
    {
      file: "icon-512.png",
      width: 512,
      height: 512,
      html: icon(512, 0.52, true),
    },
    {
      file: "icon-maskable-512.png",
      width: 512,
      height: 512,
      html: icon(512, 0.41, false),
    },
  ]

const work = mkdtempSync(join(tmpdir(), "brand-"))
try {
  for (const target of targets) {
    const html = join(work, `${target.file}.html`)
    writeFileSync(html, target.html)
    const out = join(publicDir, target.file)
    const run = Bun.spawnSync([
      chrome,
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--default-background-color=00000000",
      `--window-size=${target.width},${target.height}`,
      `--screenshot=${out}`,
      `file://${html}`,
    ])
    if (run.exitCode !== 0) {
      throw new Error(
        `Chrome failed on ${target.file}: ${run.stderr.toString()}`
      )
    }
    console.log(`wrote public/${target.file}`)
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
