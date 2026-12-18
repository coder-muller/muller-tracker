import { describe, expect, test } from "bun:test"

import { agentInitials, clientName, holdLines } from "@/lib/agents/avatar"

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

describe("holdLines", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z")

  test("names the agent, how long it has worked and its last signal", () => {
    expect(
      holdLines(
        {
          name: "Claude Code no Mac",
          claimedAt: "2026-12-18T11:48:00.000Z",
          lastSignalAt: "2026-12-18T11:58:00.000Z",
        },
        now
      )
    ).toEqual([
      "Claude Code no Mac",
      "trabalhando desde há 12 min",
      "último sinal há 2 min",
    ])
  })

  test("leaves out the signal the holder has not sent yet", () => {
    expect(
      holdLines(
        {
          name: "Codex",
          claimedAt: "2026-12-18T11:00:00.000Z",
          lastSignalAt: null,
        },
        now
      )
    ).toEqual(["Codex", "trabalhando desde há 1 h"])
  })

  test("only the name when there is no claim time", () => {
    expect(
      holdLines({ name: "Codex", claimedAt: null, lastSignalAt: null }, now)
    ).toEqual(["Codex"])
  })
})
