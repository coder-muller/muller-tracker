import { describe, expect, test } from "bun:test"

import { MARK_PALETTES } from "../workspaces/shared"
import {
  AGENT_ICONS,
  canApprove,
  clientLabel,
  defaultAgentAvatar,
  isAgentAvatar,
  parseClientInfo,
  canComplete,
  canReturn,
  compareStatus,
  isPrUrl,
  isProjectKey,
  normalizePrUrl,
  normalizeProjectKey,
  parseTaskCode,
  prLabel,
  STATUS_ORDER,
  STATUS_RANK,
  suggestProjectKey,
  taskCode,
  TASK_STATUSES,
  type TaskStatus,
} from "./shared"

describe("task codes", () => {
  test("join a key and a number, and parse them back in any case", () => {
    expect(taskCode("CAL", 14)).toBe("CAL-14")
    expect(parseTaskCode("CAL-14")).toEqual({ key: "CAL", number: 14 })
    expect(parseTaskCode(" cal-14 ")).toEqual({ key: "CAL", number: 14 })
  })

  test.each([
    "CAL",
    "C-14",
    "CALENDAR-1",
    "CAL-0",
    "CAL-01",
    "CAL-1x",
    "-3",
    "",
  ])("does not parse %j", (value) => {
    expect(parseTaskCode(value)).toBeNull()
  })
})

describe("project keys", () => {
  test("are 2 to 5 letters A to Z", () => {
    for (const key of ["AB", "CAL", "CORE", "ABCDE"]) {
      expect(isProjectKey(key)).toBe(true)
    }
    for (const key of ["A", "ABCDEF", "ab", "A1", "A-B", "ÁB", ""]) {
      expect(isProjectKey(key)).toBe(false)
    }
  })

  test("normalize drops accents, digits and symbols, and caps the length", () => {
    expect(normalizeProjectKey("cál 1!")).toBe("CAL")
    expect(normalizeProjectKey("abcdefgh")).toBe("ABCDE")
  })

  test("suggest follows the approved prototype's keys", () => {
    expect(suggestProjectKey("Müller Calendar")).toBe("CAL")
    expect(suggestProjectKey("CGM Service")).toBe("CGM")
    expect(suggestProjectKey("Müller Core")).toBe("CORE")
    expect(suggestProjectKey("Painel")).toBe("PAI")
    expect(suggestProjectKey("API")).toBe("API")
  })

  test("suggest skips keys that are taken and never returns an invalid one", () => {
    expect(suggestProjectKey("Müller Calendar", ["CAL"])).toBe("CALE")
    const taken = ["CAL", "CALE", "CALEN", "MC"]
    const key = suggestProjectKey("Müller Calendar", taken)
    expect(taken).not.toContain(key)
    expect(isProjectKey(key)).toBe(true)
  })

  test("suggest copes with names without letters", () => {
    expect(suggestProjectKey("")).toBe("")
    expect(suggestProjectKey("1234")).toBe("")
    expect(suggestProjectKey("é")).toBe("")
    expect(suggestProjectKey("Ágora")).toBe("AGORA")
  })
})

describe("pull request urls", () => {
  const url = "https://github.com/coder-muller/muller-tracker/pull/62"

  test("accepts exactly a github.com pull request", () => {
    expect(isPrUrl(url)).toBe(true)
    expect(isPrUrl("https://github.com/a/b/pull/0")).toBe(false)
    expect(isPrUrl("http://github.com/a/b/pull/1")).toBe(false)
    expect(isPrUrl("https://github.com/a/b/issues/1")).toBe(false)
    expect(isPrUrl("https://evil.com/github.com/a/b/pull/1")).toBe(false)
    expect(isPrUrl("https://github.com.evil.com/a/b/pull/1")).toBe(false)
    expect(isPrUrl(`${url}/files`)).toBe(false)
    expect(isPrUrl(null)).toBe(false)
    expect(isPrUrl("https://github.com/../b/pull/1")).toBe(false)
    expect(isPrUrl("https://github.com/a/./pull/1")).toBe(false)
  })

  test("normalize cleans up what a person pastes", () => {
    expect(normalizePrUrl(url)).toBe(url)
    expect(normalizePrUrl(`  ${url}/  `)).toBe(url)
    expect(normalizePrUrl(`${url}/files`)).toBe(url)
    expect(normalizePrUrl(`${url}/commits/abc123?x=1`)).toBe(url)
    expect(normalizePrUrl(`${url}#issuecomment-1`)).toBe(url)
    expect(normalizePrUrl(`${url}?diff=split`)).toBe(url)
  })

  test.each([
    "",
    "not a url",
    "http://github.com/a/b/pull/1",
    "https://gitlab.com/a/b/pull/1",
    "https://github.com/a/b",
    "https://github.com/a/b/pull/",
    "https://github.com/a/b/pull/x",
    "https://github.com/a/b/pull/12abc",
    "javascript:alert(1)//github.com/a/b/pull/1",
    "https://github.com/a b/c/pull/1",
    "https://github.com/../b/pull/1",
    "https://github.com/a/../pull/1",
    "https://github.com/./b/pull/1",
  ])("normalize refuses %j", (value) => {
    expect(normalizePrUrl(value)).toBeNull()
  })

  test("label reads owner/repo#number", () => {
    expect(prLabel(url)).toBe("coder-muller/muller-tracker#62")
    expect(prLabel("https://example.com")).toBeNull()
  })
})

describe("status flow", () => {
  test("ranks follow the list order, with what waits on a person first", () => {
    expect([...STATUS_ORDER]).toEqual([
      "review",
      "approved",
      "doing",
      "todo",
      "done",
    ])
    for (const status of TASK_STATUSES) {
      expect(STATUS_ORDER[STATUS_RANK[status]]).toBe(status)
    }
    const shuffled: TaskStatus[] = ["done", "todo", "review"]
    expect(shuffled.toSorted(compareStatus)).toEqual(["review", "todo", "done"])
  })

  test("approve, return and complete apply from the right statuses only", () => {
    expect(TASK_STATUSES.filter(canApprove)).toEqual(["review"])
    expect(TASK_STATUSES.filter(canReturn)).toEqual(["review", "approved"])
    expect(TASK_STATUSES.filter(canComplete)).toEqual(["approved"])
  })
})

describe("agent appearance", () => {
  test("a key without a pick wears initials in a palette taken from its name", () => {
    const avatar = defaultAgentAvatar("Claude Code no Mac")
    expect(avatar.icon).toBe("initials")
    expect(MARK_PALETTES).toContain(avatar.palette)
    expect(defaultAgentAvatar("Claude Code no Mac")).toEqual(avatar)
  })

  test("a look is a known palette with a known icon", () => {
    expect(isAgentAvatar({ palette: "oceano", icon: "robot" })).toBe(true)
    for (const icon of AGENT_ICONS) {
      expect(isAgentAvatar({ palette: "brasa", icon })).toBe(true)
    }
    expect(isAgentAvatar({ palette: "neon", icon: "robot" })).toBe(false)
    expect(isAgentAvatar({ palette: "oceano", icon: "dragon" })).toBe(false)
    expect(isAgentAvatar({ palette: "oceano" })).toBe(false)
    expect(isAgentAvatar(null)).toBe(false)
    expect(isAgentAvatar("oceano")).toBe(false)
  })

  test("the eight icons of the contract", () => {
    expect([...AGENT_ICONS]).toEqual([
      "initials",
      "robot",
      "sparkles",
      "terminal",
      "code",
      "cpu",
      "bolt",
      "brain",
    ])
  })
})

describe("the program an agent connects with", () => {
  test("reads the name and version a client introduced itself with", () => {
    expect(parseClientInfo({ name: "claude-code", version: "2.1.0" })).toEqual({
      name: "claude-code",
      version: "2.1.0",
    })
    expect(parseClientInfo({ name: "cursor" })).toEqual({
      name: "cursor",
      version: null,
    })
  })

  test("drops control characters, trims and caps the lengths", () => {
    expect(
      parseClientInfo({ name: "  codex-cli\u0000\n", version: " 0.4 \u0007" })
    ).toEqual({ name: "codex-cli", version: "0.4" })
    const long = parseClientInfo({ name: "x".repeat(500), version: "1" })
    expect(long?.name).toHaveLength(80)
  })

  test("is nothing when it names nothing", () => {
    expect(parseClientInfo(undefined)).toBeNull()
    expect(parseClientInfo("claude")).toBeNull()
    expect(parseClientInfo({ version: "1" })).toBeNull()
    expect(parseClientInfo({ name: "   " })).toBeNull()
    expect(parseClientInfo({ name: 12 })).toBeNull()
  })

  test("reads in a line", () => {
    expect(clientLabel({ name: "claude-code", version: "2.1.0" })).toBe(
      "claude-code 2.1.0"
    )
    expect(clientLabel({ name: "cursor", version: null })).toBe("cursor")
  })
})
