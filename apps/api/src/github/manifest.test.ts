import { describe, expect, test } from "bun:test"

import {
  buildManifest,
  githubCallbackUrls,
  isOrgLogin,
  manifestAction,
} from "./manifest"

describe("manifest", () => {
  test("names the app, wires every callback and asks for merge permissions only", () => {
    const manifest = buildManifest({
      baseUrl: "https://tracker.example.com/",
      production: true,
    })
    expect(manifest.name).toBe("Müller Tracker")
    expect(manifest.url).toBe("https://tracker.example.com")
    expect(manifest.redirect_url).toBe(
      "https://tracker.example.com/api/github/manifest/callback"
    )
    expect(manifest.callback_urls).toEqual([
      "https://tracker.example.com/api/github/oauth/callback",
    ])
    expect(manifest.setup_url).toBe(
      "https://tracker.example.com/api/github/install/callback"
    )
    expect(manifest.setup_on_update).toBe(true)
    expect(manifest.public).toBe(true)
    expect(manifest.hook_attributes.active).toBe(false)
    expect(manifest.default_permissions).toEqual({
      pull_requests: "write",
      contents: "write",
      checks: "read",
      statuses: "read",
      metadata: "read",
    })
    expect("default_events" in manifest).toBe(false)
  })

  test("outside production the host joins the name, within GitHub's limit", () => {
    const manifest = buildManifest({
      baseUrl: "http://localhost:5173",
      production: false,
    })
    expect(manifest.name).toBe("Müller Tracker (localhost:5173)")
    expect(
      buildManifest({
        baseUrl: `https://${"a".repeat(60)}.example.com`,
        production: false,
      }).name.length
    ).toBeLessThanOrEqual(34)
  })

  test("callbacks live under the app origin's /api", () => {
    expect(githubCallbackUrls("http://localhost:5173").oauth).toBe(
      "http://localhost:5173/api/github/oauth/callback"
    )
  })

  test("the form goes to the person's settings or an organization's, with the state", () => {
    expect(manifestAction("https://github.com", "a b")).toBe(
      "https://github.com/settings/apps/new?state=a%20b"
    )
    expect(manifestAction("https://github.com", "s", "my-org")).toBe(
      "https://github.com/organizations/my-org/settings/apps/new?state=s"
    )
  })

  test("only organization-looking names are accepted", () => {
    expect(isOrgLogin("my-org")).toBe(true)
    expect(isOrgLogin("a/b")).toBe(false)
    expect(isOrgLogin("-bad")).toBe(false)
    expect(isOrgLogin("a".repeat(40))).toBe(false)
  })
})
