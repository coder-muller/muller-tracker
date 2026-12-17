import { readdirSync, readFileSync, statSync } from "node:fs"
import { extname, join, resolve, sep } from "node:path"
import { Hono, type Context, type MiddlewareHandler } from "hono"
import { secureHeaders } from "hono/secure-headers"

import { app } from "./app"
import { compress, JSON_ENCODINGS } from "./http/compression"
import {
  ifNoneMatchHits,
  notModifiedSince,
  weakEtagOf,
} from "./http/conditional"

/**
 * Per-page HTML baked by the web build: `seoPages` in apps/web/vite.config.ts
 * writes one head per page plus a 404 page and a manifest.json (the page
 * table, in matching order) into dist/_pages.
 */
const PAGES_DIR = "_pages"
const NOT_FOUND_PAGE = "404.html"

const NO_CACHE = "no-cache"
const IMMUTABLE = "public, max-age=31536000, immutable"

type Encoding = "zstd" | "br" | "gzip"
type StaticEncoding = "br" | "gzip"
type Variants = { br: boolean; gzip: boolean }

const SUFFIX: Record<StaticEncoding, string> = { br: ".br", gzip: ".gz" }
const JSON_MIN_SIZE = 1024
const NO_BODY_STATUS = new Set([101, 204, 206, 304])

// Picks the best encoding the client accepts: honours q-values (q=0 refuses)
// and "*", and prefers brotli over gzip on ties.
function negotiate<T extends Encoding>(
  header: string | undefined | null,
  available: T[]
): T | null {
  if (!header) return null
  const q = new Map<string, number>()
  for (const part of header.split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";")
    if (!name) continue
    let value = 1
    for (const param of params) {
      const [key, raw] = param.split("=").map((x) => x.trim())
      if (key === "q") {
        const parsed = Number(raw)
        value = Number.isFinite(parsed) ? parsed : 0
      }
    }
    q.set(name.trim(), value)
  }
  let best: T | null = null
  let bestQ = 0
  for (const encoding of available) {
    const value = q.get(encoding) ?? q.get("*") ?? 0
    if (value > bestQ) {
      best = encoding
      bestQ = value
    }
  }
  return best
}

type StaticFile = { size: number; mtimeMs: number }

// One walk at startup: the build output never changes while the server runs,
// so serving needs no fs.stat per request. Files added later are not served.
function scanDist(root: string) {
  const files = new Map<string, StaticFile>()
  const variants = new Map<string, Variants>()
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      try {
        if (entry.isDirectory()) {
          walk(path)
          continue
        }
        // Symlinks count when they point at a regular file, as stat did.
        const info =
          entry.isFile() || entry.isSymbolicLink() ? statSync(path) : null
        if (!info?.isFile()) continue
        files.set(path, { size: info.size, mtimeMs: info.mtimeMs })
      } catch {
        // A dangling symlink or an unreadable entry: skip it, keep walking.
        continue
      }
      for (const encoding of ["br", "gzip"] as const) {
        const suffix = SUFFIX[encoding]
        if (!path.endsWith(suffix)) continue
        const base = path.slice(0, -suffix.length)
        const found = variants.get(base) ?? { br: false, gzip: false }
        found[encoding] = true
        variants.set(base, found)
      }
    }
  }
  try {
    walk(root)
  } catch {
    // Missing dist: nothing to precompress, requests 404 as before.
  }
  return { files, variants }
}

type FileRequest = {
  method: string
  acceptEncoding?: string
  ifNoneMatch?: string
  ifModifiedSince?: string
}

const fileRequest = (c: Context): FileRequest => ({
  method: c.req.method,
  acceptEncoding: c.req.header("Accept-Encoding"),
  ifNoneMatch: c.req.header("If-None-Match"),
  ifModifiedSince: c.req.header("If-Modified-Since"),
})

function fileResponse(
  request: FileRequest,
  path: string,
  files: Map<string, StaticFile>,
  cacheControl: string,
  variants?: Variants,
  contentType?: string,
  extra: { status?: number; headers?: Record<string, string> } = {}
) {
  const meta = files.get(path)!
  const file = Bun.file(path)
  const headers: Record<string, string> = {
    "Cache-Control": cacheControl,
    "Content-Type": contentType ?? file.type,
    ...extra.headers,
  }
  const status = extra.status ?? 200
  // Hashed assets never change under their URL; everything else revalidates
  // with a weak validator (size + mtime) so unchanged files cost a 304.
  // (Not on an error page: a 304 for it would turn a revisit into "unchanged".)
  if (cacheControl !== IMMUTABLE && status === 200) {
    headers["ETag"] =
      `W/"${meta.size.toString(36)}-${Math.floor(meta.mtimeMs).toString(36)}"`
    headers["Last-Modified"] = new Date(meta.mtimeMs).toUTCString()
  }
  if (variants) headers["Vary"] = "Accept-Encoding"

  if (headers["ETag"]) {
    const fresh = request.ifNoneMatch
      ? ifNoneMatchHits(request.ifNoneMatch, headers["ETag"])
      : notModifiedSince(request.ifModifiedSince, meta.mtimeMs)
    if (fresh) return new Response(null, { status: 304, headers })
  }

  let body = file
  let size = meta.size
  if (variants) {
    const available: StaticEncoding[] = []
    if (variants.br) available.push("br")
    if (variants.gzip) available.push("gzip")
    const encoding = negotiate(request.acceptEncoding, available)
    if (encoding) {
      const variantPath = path + SUFFIX[encoding]
      body = Bun.file(variantPath)
      size = files.get(variantPath)?.size ?? body.size
      headers["Content-Encoding"] = encoding
    }
  }
  headers["Content-Length"] = String(size)
  return new Response(request.method === "HEAD" ? null : body, {
    status,
    headers,
  })
}

type PageRoute = { segments: string[]; file: string; index: boolean }

// The page table the web build wrote, in matching order (static paths before
// `$param` ones). A build without it (older output, tests) serves the one
// index.html for everything, as before.
function loadPages(root: string, files: Map<string, StaticFile>) {
  let raw: unknown
  try {
    raw = JSON.parse(
      readFileSync(join(root, PAGES_DIR, "manifest.json"), "utf8")
    )
  } catch {
    return null
  }
  if (!Array.isArray(raw)) return null
  const routes: PageRoute[] = []
  for (const entry of raw) {
    const { path, file, index } = entry ?? {}
    if (typeof path !== "string" || typeof file !== "string") continue
    const target = join(root, PAGES_DIR, file)
    if (!files.has(target)) continue
    routes.push({
      segments: path.split("/").filter(Boolean),
      file: target,
      // Fail closed: an entry without the flag is never indexed.
      index: index === true,
    })
  }
  const notFound = join(root, PAGES_DIR, NOT_FOUND_PAGE)
  return { routes, notFound: files.has(notFound) ? notFound : null }
}

const matchRoute = (routes: PageRoute[], pathname: string) => {
  const parts = pathname.split("/").filter(Boolean)
  return routes.find(
    ({ segments }) =>
      segments.length === parts.length &&
      segments.every((part, i) => part.startsWith("$") || part === parts[i])
  )
}

const NOINDEX = { "X-Robots-Tag": "noindex" }

/**
 * Conditional GET for API JSON, plus compression. Order matters: the ETag is
 * the hash of the raw body, so an If-None-Match hit answers 304 before any
 * compression work, and the same tag is valid for every Content-Encoding.
 *
 * Caching reasoning:
 * - A route's own Cache-Control always wins. A `no-store` response (every
 *   /api/workspaces, /api/account and /api/me one) is never
 *   downgraded: it still gets an ETag and answers 304 to a client that
 *   explicitly sends If-None-Match (an in-memory cache in the app can do
 *   that), but browsers will not store it, so they never revalidate it.
 * - Without a Cache-Control we set `private, no-cache`: stored only in the
 *   user's own browser cache and revalidated on every use.
 * - Content varies by Accept-Encoding and, for the workspace-scoped routes, by
 *   the x-workspace-id header, so both are listed in Vary. The session cookie
 *   is not: the cache is per browser profile, and after a sign-out/sign-in as
 *   someone else a 304 can only happen when the new user's body hashes to the
 *   exact same tag, i.e. identical content, which leaks nothing.
 * - /api/auth/* is untouched.
 */
const WORKSPACE_HEADER = "x-workspace-id"
const NO_ETAG_PREFIX = "/api/auth/"

async function finalizeJson(
  method: string,
  path: string,
  request: Headers,
  res: Response
) {
  const type = res.headers.get("Content-Type") ?? ""
  if (
    method === "HEAD" ||
    !type.startsWith("application/json") ||
    res.headers.has("Content-Encoding") ||
    NO_BODY_STATUS.has(res.status) ||
    !res.body
  ) {
    return res
  }
  const acceptEncoding = request.get("Accept-Encoding")
  const encoding = negotiate(acceptEncoding, JSON_ENCODINGS)
  const declared = Number(res.headers.get("Content-Length"))
  const conditional =
    method === "GET" &&
    res.status === 200 &&
    !path.startsWith(NO_ETAG_PREFIX) &&
    !res.headers.has("ETag")
  if (
    !conditional &&
    (!encoding || (declared > 0 && declared < JSON_MIN_SIZE))
  ) {
    return res
  }

  const raw = await res.bytes()
  const headers = new Headers(res.headers)
  headers.append("Vary", "Accept-Encoding")
  if (path.startsWith("/api/workspaces/")) {
    headers.append("Vary", WORKSPACE_HEADER)
  }

  if (conditional) {
    const etag = weakEtagOf(raw)
    headers.set("ETag", etag)
    if (!headers.has("Cache-Control")) {
      headers.set("Cache-Control", "private, no-cache")
    }
    if (ifNoneMatchHits(request.get("If-None-Match"), etag)) {
      headers.delete("Content-Type")
      headers.delete("Content-Length")
      return new Response(null, { status: 304, headers })
    }
  }

  let body: Uint8Array = raw
  if (encoding && raw.byteLength >= JSON_MIN_SIZE) {
    body = await compress(encoding, raw)
    headers.set("Content-Encoding", encoding)
  }
  headers.set("Content-Length", String(body.byteLength))
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  })
}

export const compressJsonResponses: MiddlewareHandler = async (c, next) => {
  await next()
  c.res = await finalizeJson(c.req.method, c.req.path, c.req.raw.headers, c.res)
}

export function createServer(
  options: {
    webDist?: string
    /** Where the browser PUTs uploads (R2); passed in so tests need no env. */
    uploadOrigin?: string
  } = {}
) {
  const server = new Hono()
    .use(
      secureHeaders({
        contentSecurityPolicy: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // The theme provider injects a <style> element at runtime.
          styleSrc: ["'self'", "'unsafe-inline'"],
          // https: covers legacy photo URLs, DiceBear and the R2 redirects;
          // blob: is the local preview of a photo being cropped.
          imgSrc: ["'self'", "data:", "blob:", "https:"],
          fontSrc: ["'self'"],
          // Uploads go straight from the browser to R2.
          connectSrc: [
            "'self'",
            ...(options.uploadOrigin ? [options.uploadOrigin] : []),
          ],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
        },
      })
    )
    .use("/api/*", compressJsonResponses)
    .route("/", app)
    // Unmatched API paths must never fall through to the SPA.
    .all("/api/*", (c) => c.json({ message: "Not Found" }, 404))
    .onError((err, c) => {
      console.error(err)
      return c.json({ message: "Internal Server Error" }, 500)
    })

  if (options.webDist) {
    const root = resolve(options.webDist)
    const { files, variants } = scanDist(root)
    const pages = loadPages(root, files)

    server.use("*", async (c, next) => {
      if (c.req.method !== "GET" && c.req.method !== "HEAD") return next()

      let pathname: string
      try {
        pathname = decodeURIComponent(c.req.path)
      } catch {
        return c.text("Bad Request", 400)
      }
      if (pathname.includes("\0") || pathname.includes("\\")) {
        return c.text("Bad Request", 400)
      }

      // The baked pages are served only through their route, never as copies
      // under their own URL.
      if (
        pages &&
        (pathname === `/${PAGES_DIR}` || pathname.startsWith(`/${PAGES_DIR}/`))
      ) {
        return c.text("Not Found", 404)
      }

      const isAsset = pathname.startsWith("/assets/")
      // Prefixing "." keeps leading slashes from making the path absolute.
      const target = resolve(root, `.${pathname}`)
      const inside = target === root || target.startsWith(root + sep)

      if (inside && files.has(target)) {
        return fileResponse(
          fileRequest(c),
          target,
          files,
          isAsset ? IMMUTABLE : NO_CACHE,
          variants.get(target),
          undefined,
          // The SPA shell (/index.html) is reachable under its file name
          // too; only its routes may be indexed.
          pages && extname(target) === ".html" ? { headers: NOINDEX } : {}
        )
      }

      // Missing assets and missing files with an extension stay 404.
      if (isAsset || extname(pathname) !== "") {
        return c.text("Not Found", 404)
      }

      // A known page gets its own baked head (title, description, robots);
      // an unknown path gets a real 404 status with the baked not-found page,
      // which is the SPA shell, so the client router renders its not-found
      // screen. Without the manifest (older build) every path gets index.html.
      if (pages) {
        const page = matchRoute(pages.routes, pathname)
        const file = page?.file ?? pages.notFound
        if (file) {
          const visible = page?.index === true
          return fileResponse(
            fileRequest(c),
            file,
            files,
            NO_CACHE,
            variants.get(file),
            "text/html; charset=utf-8",
            {
              status: page ? 200 : 404,
              headers: visible ? undefined : NOINDEX,
            }
          )
        }
      }

      // SPA fallback so client-side routes work.
      const index = join(root, "index.html")
      if (!files.has(index)) return c.text("Not Found", 404)
      return fileResponse(
        fileRequest(c),
        index,
        files,
        NO_CACHE,
        variants.get(index),
        "text/html; charset=utf-8"
      )
    })
  }

  return server
}
