import { APIError } from "better-auth/api"
import { describe, expect, test } from "bun:test"

import { MARK_PALETTES, MARK_SHAPES } from "./shared"
import {
  assertNotSetByClient,
  validateNewWorkspaceLogo,
  validateWorkspaceFields,
} from "./workspace-input"

function codeOf(fn: () => void) {
  try {
    fn()
  } catch (error) {
    return error instanceof APIError ? error.body?.code : undefined
  }
  return undefined
}

describe("validateNewWorkspaceLogo", () => {
  test("accepts no logo at all", () => {
    for (const logo of [undefined, null, ""]) {
      expect(codeOf(() => validateNewWorkspaceLogo(logo))).toBeUndefined()
    }
  })

  test.each([
    "https://example.com/a.png",
    "https://api.dicebear.com/11.x/slice/svg?seed=abcdefgh",
    "/api/images/workspaces/s/logo/x.webp",
    42,
  ])("rejects %p with LOGO_UPLOAD_ONLY", (logo) => {
    expect(codeOf(() => validateNewWorkspaceLogo(logo))).toBe(
      "LOGO_UPLOAD_ONLY"
    )
  })
})

describe("validateWorkspaceFields and the mark", () => {
  test("accepts every shape and palette, and a request without them", () => {
    for (const markShape of MARK_SHAPES) {
      expect(
        codeOf(() => validateWorkspaceFields({ name: "Casa", markShape }))
      ).toBeUndefined()
    }
    for (const markPalette of MARK_PALETTES) {
      expect(
        codeOf(() => validateWorkspaceFields({ markPalette }))
      ).toBeUndefined()
    }
    expect(
      codeOf(() => validateWorkspaceFields({ name: "Casa" }))
    ).toBeUndefined()
    expect(codeOf(() => validateWorkspaceFields(undefined))).toBeUndefined()
  })

  test.each([
    { markShape: "estrela" },
    { markShape: "espiral" },
    { markShape: null },
    { markShape: 3 },
    { markPalette: "neon" },
    { markPalette: "" },
    { markShape: "anel", markPalette: "neon" },
  ])("rejects %j with INVALID_MARK", (fields) => {
    expect(
      codeOf(() => validateWorkspaceFields({ name: "Casa", ...fields }))
    ).toBe("INVALID_MARK")
  })
})

describe("assertNotSetByClient", () => {
  test("refuses a present key, even null, and passes without it", () => {
    expect(
      codeOf(() =>
        assertNotSetByClient({ image: null }, "image", "IMAGE_UPLOAD_ONLY")
      )
    ).toBe("IMAGE_UPLOAD_ONLY")
    expect(
      codeOf(() =>
        assertNotSetByClient({ logo: "x" }, "logo", "LOGO_UPLOAD_ONLY")
      )
    ).toBe("LOGO_UPLOAD_ONLY")
    expect(
      codeOf(() =>
        assertNotSetByClient({ name: "x" }, "image", "IMAGE_UPLOAD_ONLY")
      )
    ).toBeUndefined()
    expect(
      codeOf(() =>
        assertNotSetByClient(undefined, "image", "IMAGE_UPLOAD_ONLY")
      )
    ).toBeUndefined()
  })
})
