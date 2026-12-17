import { APIError } from "better-auth/api"
import { describe, expect, test } from "bun:test"

import { workspaceLogoUrl } from "./shared"
import {
  assertNotSetByClient,
  validateNewWorkspaceLogo,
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
  test("accepts no logo or a generated one", () => {
    for (const logo of [undefined, null, "", workspaceLogoUrl("abcdefgh")]) {
      expect(codeOf(() => validateNewWorkspaceLogo(logo))).toBeUndefined()
    }
  })

  test.each([
    "https://example.com/a.png",
    "/api/images/workspaces/s/logo/x.webp",
    "data:image/png;base64,AAAA",
    42,
  ])("rejects %p with INVALID_LOGO", (logo) => {
    expect(codeOf(() => validateNewWorkspaceLogo(logo))).toBe("INVALID_LOGO")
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
