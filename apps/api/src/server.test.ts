import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  brotliCompressSync,
  gunzipSync,
  gzipSync,
  zstdDecompressSync,
} from "node:zlib"
import { Hono, type Handler } from "hono"

import { compressJsonResponses, createServer } from "./server"

const BIG_JS = "console.log('compress me');".repeat(100)
const BIG_HTML = `<!doctype html><div id="root">${"x".repeat(2000)}</div>`
const INDEX_HTML = BIG_HTML

const SECRET = "sentinel-5f0c9a1e-outside-web-dist"

let parent: string
let dir: string
let server: ReturnType<typeof createServer>

beforeAll(async () => {
  parent = await mkdtemp(join(tmpdir(), "web-parent-"))
  dir = join(parent, "dist")
  await mkdir(join(dir, "assets"), { recursive: true })
  await writeFile(join(parent, "secret.txt"), SECRET)
  await writeFile(join(dir, "index.html"), BIG_HTML)
  await writeFile(join(dir, "index.html.br"), brotliCompressSync(BIG_HTML))
  await writeFile(join(dir, "index.html.gz"), gzipSync(BIG_HTML))
  await writeFile(join(dir, "assets", "big-abc.js"), BIG_JS)
  await writeFile(
    join(dir, "assets", "big-abc.js.br"),
    brotliCompressSync(BIG_JS)
  )
  await writeFile(join(dir, "assets", "big-abc.js.gz"), gzipSync(BIG_JS))
  await writeFile(join(dir, "assets", "app-abc123.js"), "console.log(1)")
  server = createServer({ webDist: dir })
})

afterAll(async () => {
  await rm(parent, { recursive: true, force: true })
})

describe("server with web build", () => {
  test("unmatched /api path returns JSON 404", async () => {
    const res = await server.request("/api/x")
    expect(res.status).toBe(404)
    expect(res.headers.get("content-type")).toContain("application/json")
    expect(await res.json()).toEqual({ message: "Not Found" })
  })

  test("/ serves index.html with no-cache", async () => {
    const res = await server.request("/")
    expect(res.status).toBe(200)
    expect(await res.text()).toBe(INDEX_HTML)
    expect(res.headers.get("cache-control")).toBe("no-cache")
  })

  test("client routes get the index.html shell", async () => {
    const paths = ["/", "/some/client/route", "/with?query=1"]
    const bodies = await Promise.all(
      paths.map(async (path) => (await server.request(path)).text())
    )
    for (const body of bodies) expect(body).toBe(INDEX_HTML)
  })

  test("index.html is a 304 for its own validator", async () => {
    const first = await server.request("/some/client/route")
    const etag = first.headers.get("etag")!
    const again = await server.request("/some/client/route", {
      headers: { "If-None-Match": etag },
    })
    expect(again.status).toBe(304)
  })

  test("hashed assets are immutable", async () => {
    const res = await server.request("/assets/app-abc123.js")
    expect(res.status).toBe(200)
    expect(await res.text()).toBe("console.log(1)")
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable"
    )
  })

  test("missing assets are 404, not the SPA", async () => {
    const res = await server.request("/assets/missing.js")
    expect(res.status).toBe(404)
  })

  test("security headers include CSP", async () => {
    const res = await server.request("/")
    const csp = res.headers.get("content-security-policy")
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    const api = await server.request("/api/health")
    expect(api.headers.get("content-security-policy")).toBe(csp)
  })

  test.each([
    "/..%2f..%2fetc/passwd",
    "/../../etc/passwd",
    "/assets/..%2f..%2f..%2fetc/passwd",
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
    "/..%5csecret.txt",
    "/assets/../../secret.txt",
    "//secret.txt",
  ])("path traversal does not escape webDist: %s", async (path) => {
    const res = await server.request(path)
    const body = await res.text()
    expect(body).not.toContain("root:")
    expect(body).not.toContain(SECRET)
    expect(
      body === INDEX_HTML || res.status === 404 || res.status === 400
    ).toBe(true)
  })

  test("malformed percent-encoding is not a server error", async () => {
    const res = await server.request("/%E0%A4%A")
    expect(res.status).toBeLessThan(500)
  })

  test.each(["/missing.js", "/favicon.ico", "/assets/"])(
    "missing file %s is a plain 404",
    async (path) => {
      const res = await server.request(path)
      expect(res.status).toBe(404)
      expect(res.headers.get("content-type")).not.toContain("text/html")
    }
  )

  test("HEAD / returns headers without a body", async () => {
    const res = await server.request("/", { method: "HEAD" })
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/html")
    expect(await res.text()).toBe("")
  })

  test("POST / is not served as HTML", async () => {
    const res = await server.request("/", { method: "POST" })
    expect(res.status).not.toBe(200)
    expect(await res.text()).not.toBe(INDEX_HTML)
  })
})

describe("content security policy", () => {
  const origin = "https://acc.r2.cloudflarestorage.com"

  test("connect-src allows the R2 origin when given, img-src allows blob:", async () => {
    const res = await createServer({ uploadOrigin: origin }).request(
      "/api/health"
    )
    const csp = res.headers.get("content-security-policy") ?? ""
    expect(csp).toContain(`connect-src 'self' ${origin}`)
    expect(csp).toContain("img-src 'self' data: blob: https:")
  })

  test("connect-src stays same-origin without it", async () => {
    const res = await createServer().request("/api/health")
    const csp = res.headers.get("content-security-policy") ?? ""
    expect(csp).toContain("connect-src 'self';")
  })
})

describe("server without web build", () => {
  const apiOnly = createServer()

  test("/ is 404", async () => {
    const res = await apiOnly.request("/")
    expect(res.status).toBe(404)
  })
})

const get = (path: string, acceptEncoding?: string, method = "GET") =>
  server.request(path, {
    method,
    headers: acceptEncoding ? { "Accept-Encoding": acceptEncoding } : {},
  })

describe("static precompression", () => {
  test("serves brotli when accepted, with the original content type", async () => {
    const res = await get("/assets/big-abc.js", "gzip, br")
    expect(res.headers.get("content-encoding")).toBe("br")
    expect(res.headers.get("vary")).toBe("Accept-Encoding")
    expect(res.headers.get("content-type")).toContain("javascript")
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable"
    )
    const body = Buffer.from(await res.arrayBuffer())
    expect(res.headers.get("content-length")).toBe(String(body.length))
    expect(body.equals(brotliCompressSync(BIG_JS))).toBe(true)
  })

  test("falls back to gzip, then identity", async () => {
    const gz = await get("/assets/big-abc.js", "gzip")
    expect(gz.headers.get("content-encoding")).toBe("gzip")
    expect(gunzipSync(Buffer.from(await gz.arrayBuffer())).toString()).toBe(
      BIG_JS
    )
  })

  test.each([undefined, "identity", "deflate"])(
    "serves identity for Accept-Encoding %s",
    async (header) => {
      const res = await get("/assets/big-abc.js", header)
      expect(res.headers.get("content-encoding")).toBeNull()
      expect(res.headers.get("vary")).toBe("Accept-Encoding")
      expect(await res.text()).toBe(BIG_JS)
    }
  )

  test("honours q-values and wildcards", async () => {
    const refused = await get("/assets/big-abc.js", "br;q=0, gzip")
    expect(refused.headers.get("content-encoding")).toBe("gzip")
    const none = await get("/assets/big-abc.js", "br;q=0, gzip;q=0")
    expect(none.headers.get("content-encoding")).toBeNull()
    expect(await none.text()).toBe(BIG_JS)
    const star = await get("/assets/big-abc.js", "*")
    expect(star.headers.get("content-encoding")).toBe("br")
    const preferGzip = await get("/assets/big-abc.js", "br;q=0.2, gzip;q=0.8")
    expect(preferGzip.headers.get("content-encoding")).toBe("gzip")
    const starRefused = await get("/assets/big-abc.js", "gzip;q=0, *;q=0")
    expect(starRefused.headers.get("content-encoding")).toBeNull()
  })

  test.each(["/", "/some/client/route"])(
    "%s is negotiated too",
    async (path) => {
      const res = await get(path, "br")
      expect(res.headers.get("content-encoding")).toBe("br")
      expect(res.headers.get("content-type")).toContain("text/html")
      expect(res.headers.get("cache-control")).toBe("no-cache")
      expect(res.headers.get("vary")).toBe("Accept-Encoding")
    }
  )

  test("HEAD sends compressed headers without a body", async () => {
    const res = await get("/assets/big-abc.js", "br", "HEAD")
    expect(res.headers.get("content-encoding")).toBe("br")
    expect(Number(res.headers.get("content-length"))).toBeGreaterThan(0)
    expect(await res.text()).toBe("")
  })

  test("files without variants get no Vary", async () => {
    const res = await get("/assets/app-abc123.js", "br")
    expect(res.headers.get("content-encoding")).toBeNull()
    expect(res.headers.get("vary")).toBeNull()
  })
})

const api = createServer()
const wrap = (path: string, handler: Handler) =>
  new Hono().use("/api/*", compressJsonResponses).get(path, handler)
const getApi = (path: string, acceptEncoding?: string) =>
  api.request(path, {
    headers: acceptEncoding ? { "Accept-Encoding": acceptEncoding } : {},
  })

describe("JSON compression", () => {
  const big = { items: Array.from({ length: 200 }, (_, i) => `item-${i}`) }
  test("compresses large JSON with brotli, then gzip", async () => {
    const wrapped = wrap("/api/big", (c) => {
      c.header("Set-Cookie", "a=1; Path=/")
      c.header("Set-Cookie", "b=2; Path=/", { append: true })
      c.header("Cache-Control", "no-store")
      return c.json(big)
    })
    const br = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "br, gzip" },
    })
    expect(br.headers.get("content-encoding")).toBe("br")
    expect(br.headers.get("vary")).toContain("Accept-Encoding")
    expect(br.headers.get("cache-control")).toBe("no-store")
    expect(br.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"])
    const raw = Buffer.from(await br.arrayBuffer())
    expect(br.headers.get("content-length")).toBe(String(raw.length))
    expect(raw.length).toBeLessThan(JSON.stringify(big).length)

    const gz = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "gzip" },
    })
    expect(gz.headers.get("content-encoding")).toBe("gzip")
    expect(
      JSON.parse(gunzipSync(Buffer.from(await gz.arrayBuffer())).toString())
    ).toEqual(big)

    const identity = await wrapped.request("/api/big")
    expect(identity.headers.get("content-encoding")).toBeNull()
    expect(await identity.json()).toEqual(big)

    const refused = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "br;q=0, gzip;q=0" },
    })
    expect(refused.headers.get("content-encoding")).toBeNull()

    const head = await wrapped.request("/api/big", {
      method: "HEAD",
      headers: { "Accept-Encoding": "br" },
    })
    expect(head.headers.get("content-encoding")).toBeNull()
  })

  test("small JSON stays uncompressed", async () => {
    const res = await getApi("/api/health", "br, gzip")
    expect(res.headers.get("content-encoding")).toBeNull()
    expect(await res.json()).toBeDefined()
  })

  test("event streams are never buffered or compressed", async () => {
    let cancelled = false
    const wrapped = wrap("/api/stream", () => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("data: hi\n\n"))
        },
        cancel() {
          cancelled = true
        },
      })
      return new Response(body, {
        headers: { "Content-Type": "text/event-stream" },
      })
    })
    const res = await wrapped.request("/api/stream", {
      headers: { "Accept-Encoding": "br" },
    })
    expect(res.headers.get("content-encoding")).toBeNull()
    expect(res.headers.get("content-type")).toBe("text/event-stream")
    const reader = res.body!.getReader()
    const first = await reader.read()
    expect(new TextDecoder().decode(first.value)).toBe("data: hi\n\n")
    await reader.cancel()
    expect(cancelled).toBe(true)
  })
})

describe("zstd negotiation", () => {
  const big = { items: Array.from({ length: 200 }, (_, i) => `item-${i}`) }
  const wrapped = wrap("/api/big", (c) => c.json(big))

  test("zstd is used only when the client lists it, and preferred", async () => {
    const res = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "gzip, br, zstd" },
    })
    expect(res.headers.get("content-encoding")).toBe("zstd")
    const raw = Buffer.from(await res.arrayBuffer())
    expect(res.headers.get("content-length")).toBe(String(raw.length))
    expect(JSON.parse(zstdDecompressSync(raw).toString())).toEqual(big)

    const noZstd = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "gzip, br" },
    })
    expect(noZstd.headers.get("content-encoding")).toBe("br")
    const refused = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "zstd;q=0, gzip" },
    })
    expect(refused.headers.get("content-encoding")).toBe("gzip")
  })
})

describe("conditional GET for API JSON", () => {
  const big = { items: Array.from({ length: 200 }, (_, i) => `item-${i}`) }
  const wrapped = new Hono()
    .use("/api/*", compressJsonResponses)
    .get("/api/big", (c) => c.json(big))
    .get("/api/workspaces/big", (c) => c.json(big))
    .get("/api/auth/big", (c) => c.json(big))
    .get("/api/secret", (c) => {
      c.header("Cache-Control", "no-store")
      return c.json(big)
    })
    .post("/api/big", (c) => c.json(big))

  test("sets a weak ETag, private no-cache and Vary", async () => {
    const res = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "br" },
    })
    expect(res.headers.get("etag")).toMatch(/^W\/"[0-9a-z]+-[0-9a-z]+"$/)
    expect(res.headers.get("cache-control")).toBe("private, no-cache")
    expect(res.headers.get("vary")).toContain("Accept-Encoding")
    const scoped = await wrapped.request("/api/workspaces/big")
    expect(scoped.headers.get("vary")).toContain("x-workspace-id")
  })

  test("the tag does not depend on the encoding", async () => {
    const tags = await Promise.all(
      ["br", "gzip", "zstd", "identity"].map(async (encoding) => {
        const res = await wrapped.request("/api/big", {
          headers: { "Accept-Encoding": encoding },
        })
        return res.headers.get("etag")
      })
    )
    expect(new Set(tags).size).toBe(1)
  })

  test("If-None-Match answers 304 without a body or compression", async () => {
    const first = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "br" },
    })
    const etag = first.headers.get("etag")!
    const headers = [etag, etag.slice(2), `"nope", ${etag}`, "*"]
    const hits = await Promise.all(
      headers.map(async (header) =>
        wrapped.request("/api/big", {
          headers: { "Accept-Encoding": "br", "If-None-Match": header },
        })
      )
    )
    const bodies = await Promise.all(hits.map((res) => res.text()))
    expect(bodies).toEqual(["", "", "", ""])
    for (const res of hits) {
      expect(res.status).toBe(304)
      expect(res.headers.get("etag")).toBe(etag)
      expect(res.headers.get("content-encoding")).toBeNull()
      expect(res.headers.get("cache-control")).toBe("private, no-cache")
    }
    const stale = await wrapped.request("/api/big", {
      headers: { "Accept-Encoding": "br", "If-None-Match": 'W/"other"' },
    })
    expect(stale.status).toBe(200)
  })

  test("never downgrades no-store, still validates", async () => {
    const res = await wrapped.request("/api/secret")
    expect(res.headers.get("cache-control")).toBe("no-store")
    const hit = await wrapped.request("/api/secret", {
      headers: { "If-None-Match": res.headers.get("etag")! },
    })
    expect(hit.status).toBe(304)
    expect(hit.headers.get("cache-control")).toBe("no-store")
  })

  test("auth routes and non-GET requests get no ETag", async () => {
    const auth = await wrapped.request("/api/auth/big")
    expect(auth.headers.get("etag")).toBeNull()
    expect(auth.headers.get("cache-control")).toBeNull()
    const post = await wrapped.request("/api/big", { method: "POST" })
    expect(post.headers.get("etag")).toBeNull()
  })

  test("errors are not tagged", async () => {
    const res = await getApi("/api/missing-route")
    expect(res.status).toBe(404)
    expect(res.headers.get("etag")).toBeNull()
  })
})

const fetchStatic = (path: string, headers: Record<string, string> = {}) =>
  server.request(path, { headers })

describe("static conditional requests", () => {
  test("index.html carries validators and answers 304", async () => {
    const first = await fetchStatic("/", { "Accept-Encoding": "br" })
    const etag = first.headers.get("etag")!
    const modified = first.headers.get("last-modified")!
    expect(etag).toMatch(/^W\//)
    expect(modified).toBeTruthy()
    const byTag = await fetchStatic("/", { "If-None-Match": etag })
    expect(byTag.status).toBe(304)
    expect(byTag.headers.get("cache-control")).toBe("no-cache")
    expect(byTag.headers.get("content-security-policy")).toBeTruthy()
    expect(await byTag.text()).toBe("")
    const bySince = await fetchStatic("/some/route", {
      "If-Modified-Since": modified,
    })
    expect(bySince.status).toBe(304)
    // If-None-Match wins over If-Modified-Since.
    const mismatch = await fetchStatic("/", {
      "If-None-Match": 'W/"other"',
      "If-Modified-Since": modified,
    })
    expect(mismatch.status).toBe(200)
  })

  test("hashed assets stay immutable, without validators", async () => {
    const res = await fetchStatic("/assets/app-abc123.js")
    expect(res.headers.get("etag")).toBeNull()
    expect(res.headers.get("last-modified")).toBeNull()
  })
})

describe("server with a dangling symlink in the build", () => {
  test("skips the broken entry and still serves the rest", async () => {
    const root = await mkdtemp(join(tmpdir(), "web-dangling-"))
    try {
      const dist = join(root, "dist")
      await mkdir(join(dist, "assets"), { recursive: true })
      // Broken links before and after the real files, at both levels.
      await symlink(join(root, "missing"), join(dist, "0-broken.txt"))
      await symlink(join(root, "missing"), join(dist, "z-broken.txt"))
      await symlink(join(root, "missing"), join(dist, "assets", "0-broken.js"))
      await writeFile(join(dist, "index.html"), BIG_HTML)
      await writeFile(join(dist, "assets", "app-abc123.js"), "console.log(1)")
      const dangling = createServer({ webDist: dist })

      const index = await dangling.request("/")
      expect(index.status).toBe(200)
      expect(await index.text()).toBe(BIG_HTML)
      const asset = await dangling.request("/assets/app-abc123.js")
      expect(asset.status).toBe(200)
      expect(await asset.text()).toBe("console.log(1)")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

const page = (name: string) => `<!doctype html><title>${name}</title>`

describe("server with baked pages", () => {
  const MANIFEST = [
    { path: "/", file: "index.html", index: true },
    { path: "/about", file: "about.html", index: true },
    { path: "/items", file: "items.html", index: false },
    { path: "/docs/new", file: "docs-new.html", index: false },
    { path: "/docs/$id", file: "docs-_id.html", index: false },
  ]
  let root: string
  let baked: ReturnType<typeof createServer>

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "web-pages-"))
    const dist = join(root, "dist")
    await mkdir(join(dist, "_pages"), { recursive: true })
    await writeFile(join(dist, "index.html"), page("base"))
    await writeFile(join(dist, "robots.txt"), "User-agent: *\nAllow: /\n")
    await writeFile(join(dist, "sitemap.xml"), "<urlset></urlset>")
    await Promise.all(
      (
        [
          ["index.html", "home"],
          ["about.html", "about"],
          ["items.html", "items"],
          ["docs-new.html", "docs-new"],
          ["docs-_id.html", "docs-id"],
          ["404.html", "not-found"],
        ] as const
      ).map(([file, title]) =>
        writeFile(join(dist, "_pages", file), page(title))
      )
    )
    await writeFile(
      join(dist, "_pages", "manifest.json"),
      JSON.stringify(MANIFEST)
    )
    baked = createServer({ webDist: dist })
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test("an unknown path answering 200 (soft 404) is a real 404 with the SPA and noindex", async () => {
    const res = await baked.request("/nope/at/all")
    expect(res.status).toBe(404)
    expect(res.headers.get("x-robots-tag")).toBe("noindex")
    expect(res.headers.get("content-type")).toContain("text/html")
    expect(await res.text()).toBe(page("not-found"))
    expect(res.headers.get("etag")).toBeNull()
  })

  test("a 404 answering a HEAD request keeps the status and has no body", async () => {
    const res = await baked.request("/nope", { method: "HEAD" })
    expect(res.status).toBe(404)
    expect(await res.text()).toBe("")
  })

  test.each(["/items", "/items/", "/docs/new", "/docs/abc"])(
    "private page %s is served but marked noindex",
    async (path) => {
      const res = await baked.request(path)
      expect(res.status).toBe(200)
      expect(res.headers.get("x-robots-tag")).toBe("noindex")
    }
  )

  test.each(["/", "/about", "/about/"])(
    "public page %s carrying noindex would drop it from search",
    async (path) => {
      const res = await baked.request(path)
      expect(res.status).toBe(200)
      expect(res.headers.get("x-robots-tag")).toBeNull()
      expect(res.headers.get("cache-control")).toBe("no-cache")
    }
  )

  test("a page answered with another page's head would show the wrong title", async () => {
    expect(await (await baked.request("/about")).text()).toBe(page("about"))
  })

  test("a param route swallowing a static sibling would show the wrong head", async () => {
    expect(await (await baked.request("/docs/new")).text()).toBe(
      page("docs-new")
    )
    expect(await (await baked.request("/docs/abc")).text()).toBe(
      page("docs-id")
    )
    expect((await baked.request("/docs/")).status).toBe(404)
    expect((await baked.request("/docs/a/b")).status).toBe(404)
  })

  test("a baked page not answering 304 would re-download the HTML on every visit", async () => {
    const first = await baked.request("/about")
    const again = await baked.request("/about", {
      headers: { "If-None-Match": first.headers.get("etag")! },
    })
    expect(again.status).toBe(304)
  })

  test("robots.txt and sitemap.xml are served as static files, not as the SPA", async () => {
    const robots = await baked.request("/robots.txt")
    expect(robots.status).toBe(200)
    expect(robots.headers.get("content-type")).toContain("text/plain")
    expect(await robots.text()).toContain("Allow: /")
    const sitemap = await baked.request("/sitemap.xml")
    expect(sitemap.status).toBe(200)
    expect(sitemap.headers.get("content-type")).toContain("xml")
    expect(await sitemap.text()).toBe("<urlset></urlset>")
  })

  test.each([
    "/_pages/index.html",
    "/_pages/manifest.json",
    "/_pages/",
    "/_pages",
  ])(
    "the baked copy %s exposed under its own URL would duplicate the page",
    async (path) => {
      const res = await baked.request(path)
      expect(res.status).toBe(404)
      expect(res.headers.get("content-type")).not.toContain("text/html")
    }
  )

  test("the SPA shell fetched by its file name would be indexed as a duplicate page", async () => {
    const res = await baked.request("/index.html")
    expect(res.status).toBe(200)
    expect(res.headers.get("x-robots-tag")).toBe("noindex")
  })

  test("a build without the manifest keeps answering 200 + index.html for any path", async () => {
    const dist = join(root, "old")
    await mkdir(dist, { recursive: true })
    await writeFile(join(dist, "index.html"), page("base"))
    const old = createServer({ webDist: dist })
    const responses = await Promise.all(
      ["/", "/anything/at/all"].map(async (path) => old.request(path))
    )
    const bodies = await Promise.all(responses.map((res) => res.text()))
    for (const [i, res] of responses.entries()) {
      expect(res.status).toBe(200)
      expect(res.headers.get("x-robots-tag")).toBeNull()
      expect(bodies[i]).toBe(page("base"))
    }
  })
})
