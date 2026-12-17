import { describe, expect, test } from "bun:test"

import {
  randomLogoSeed,
  WORKSPACE_LOGO_SEED_PATTERN,
  workspaceLogoUrl,
} from "../workspaces/shared"
import { diceSeedFromLogo, isUploadedImage } from "./shared"

describe("isUploadedImage", () => {
  test("is true only for our own paths", () => {
    expect(isUploadedImage("/api/images/users/u/avatar/x.webp")).toBe(true)
    expect(isUploadedImage("https://example.com/a.png")).toBe(false)
    expect(isUploadedImage(null)).toBe(false)
  })
})

describe("diceSeedFromLogo", () => {
  test("returns the seed of a generated logo", () => {
    expect(diceSeedFromLogo(workspaceLogoUrl("fulvs24d"))).toBe("fulvs24d")
  })

  test("what randomLogoSeed makes always matches the pattern", () => {
    for (let i = 0; i < 200; i++) {
      expect(WORKSPACE_LOGO_SEED_PATTERN.test(randomLogoSeed())).toBe(true)
    }
  })

  test.each([
    null,
    "",
    "https://example.com/a.png",
    "/api/images/users/u/avatar/x.webp",
    "https://api.dicebear.com/11.x/slice/svg?seed=abcdefgh",
    `${workspaceLogoUrl("abcdefgh")}&extra=1`,
    workspaceLogoUrl("short"),
    workspaceLogoUrl("ABCDEFGH"),
    "not a url",
    "http://[",
  ])("is null for %s", (value) => {
    expect(diceSeedFromLogo(value)).toBeNull()
  })
})
