import { describe, expect, test } from "bun:test"

import { isSettingsShortcut } from "./settings-shortcut"

const chord = (init: Partial<Parameters<typeof isSettingsShortcut>[0]>) =>
  isSettingsShortcut({
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    code: "Comma",
    ...init,
  })

describe("settings shortcut", () => {
  test("⌘⇧, and Ctrl+Shift+, open the settings", () => {
    expect(chord({ metaKey: true, shiftKey: true })).toBe(true)
    expect(chord({ ctrlKey: true, shiftKey: true })).toBe(true)
  })

  test("the comma alone, without Shift or with Alt, does not", () => {
    expect(chord({ shiftKey: true })).toBe(false)
    expect(chord({ metaKey: true })).toBe(false)
    expect(chord({ metaKey: true, shiftKey: true, altKey: true })).toBe(false)
    expect(chord({ metaKey: true, shiftKey: true, code: "Period" })).toBe(false)
  })
})
