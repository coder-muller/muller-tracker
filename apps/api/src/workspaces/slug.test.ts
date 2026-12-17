import { describe, expect, test } from "bun:test"

import { pickSlug, retryOnSlugConflict, slugCandidates, slugify } from "./slug"

describe("slugify", () => {
  test("folds accents and joins words with dashes", () => {
    expect(slugify("Espaço da Gestão")).toBe("espaco-da-gestao")
  })

  test("drops symbols and trims dashes", () => {
    expect(slugify("  --Meu_Espaço!!  ")).toBe("meu-espaco")
  })

  test("is empty when nothing usable remains", () => {
    expect(slugify("🙂🙂")).toBe("")
  })

  test("is capped without leaving a trailing dash", () => {
    const slug = slugify(`${"a".repeat(47)} b`)
    expect(slug.length).toBeLessThanOrEqual(48)
    expect(slug.endsWith("-")).toBe(false)
  })
})

describe("pickSlug", () => {
  test("uses the plain slug when free", () => {
    expect(pickSlug("Minha Casa", new Set())).toBe("minha-casa")
  })

  test("walks the readable suffixes, then numbers", () => {
    expect(pickSlug("Casa", new Set(["casa"]))).toBe("casa-hq")
    expect(pickSlug("Casa", new Set(["casa", "casa-hq"]))).toBe("casa-app")
    expect(
      pickSlug(
        "Casa",
        new Set(["casa", "casa-hq", "casa-app", "casa-team", "casa-cloud"])
      )
    ).toBe("casa-2")
  })

  test("falls back to a generic base for unusable names", () => {
    expect(pickSlug("🙂", new Set())).toBe("workspace")
  })

  test("falls back to a time-based slug when every candidate is taken", () => {
    const taken = new Set(slugCandidates("Casa"))
    const slug = pickSlug("Casa", taken)
    expect(taken.has(slug)).toBe(false)
    expect(slug.startsWith("casa-")).toBe(true)
  })
})

function setup(statuses: number[], taken: boolean) {
  const requests: Request[] = []
  const slugs = new Map<Request, string>()
  let call = 0
  return {
    calls: () => call,
    run: () =>
      retryOnSlugConflict({
        attempt: () => {
          const request = new Request("http://x/")
          requests.push(request)
          slugs.set(request, `slug-${requests.length}`)
          return {
            request,
            run: async () =>
              new Response(null, { status: statuses[call++] ?? 200 }),
          }
        },
        slugOf: (request) => slugs.get(request),
        isTaken: async () => taken,
      }),
  }
}

describe("retryOnSlugConflict", () => {
  test("returns a success untouched", async () => {
    const t = setup([200], true)
    expect((await t.run()).status).toBe(200)
    expect(t.calls()).toBe(1)
  })

  test("runs again when the failed attempt's slug now exists", async () => {
    const t = setup([500, 200], true)
    expect((await t.run()).status).toBe(200)
    expect(t.calls()).toBe(2)
  })

  test("gives up after three tries and returns the last failure", async () => {
    const t = setup([500, 500, 500, 200], true)
    expect((await t.run()).status).toBe(500)
    expect(t.calls()).toBe(3)
  })

  test("does not retry a failure that is not a slug conflict", async () => {
    const t = setup([500, 200], false)
    expect((await t.run()).status).toBe(500)
    expect(t.calls()).toBe(1)
  })

  test("does not retry client errors", async () => {
    const t = setup([400, 200], true)
    expect((await t.run()).status).toBe(400)
    expect(t.calls()).toBe(1)
  })
})
