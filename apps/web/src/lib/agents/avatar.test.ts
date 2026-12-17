import { describe, expect, test } from "bun:test"

import { agentInitials, clientName } from "@/lib/agents/avatar"

describe("agentInitials", () => {
  test("skips the little words", () => {
    expect(agentInitials("Codex no Mac")).toBe("CM")
    expect(agentInitials("Claude Code no Mac")).toBe("CM")
  })

  test("a single word gives its first two letters", () => {
    expect(agentInitials("Claude")).toBe("CL")
    expect(agentInitials("x")).toBe("X")
  })

  test("never comes back empty", () => {
    expect(agentInitials("   ")).toBe("?")
    expect(agentInitials("de da")).toBe("DD")
  })
})

describe("clientName", () => {
  test("names the known clients", () => {
    expect(clientName({ name: "claude-code", version: "2.1" })).toBe(
      "Claude Code 2.1"
    )
    expect(clientName({ name: "codex-cli", version: "0.9" })).toBe(
      "Codex CLI 0.9"
    )
    expect(clientName({ name: "cursor", version: null })).toBe("Cursor")
  })

  test("shows an unknown client as it came", () => {
    expect(clientName({ name: "my-agent", version: "1" })).toBe("my-agent 1")
  })

  test("says nothing without a client", () => {
    expect(clientName(null)).toBeNull()
    expect(clientName({ name: " ", version: null })).toBeNull()
  })
})
