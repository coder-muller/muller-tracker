import { describe, expect, test } from "bun:test"
import type { PrBlocker, PrStatus } from "api/github-shared"

import {
  blockerLabel,
  blockerText,
  checkDetail,
  formatDuration,
  leadBlocker,
  mainLabel,
  mergeAccess,
  mergeBlockReason,
  NO_METHOD,
  methodFor,
  readReviewAction,
  shortcutIntent,
  type ShortcutInput,
  storeReviewAction,
  type PrBlockerOfPr,
} from "@/lib/github/review"

function status(
  blockers: PrBlocker[],
  state: PrStatus["state"] = "open"
): PrStatus {
  return {
    url: "https://github.com/o/r/pull/1",
    owner: "o",
    repo: "r",
    number: 1,
    title: "t",
    state,
    headRef: "feat",
    baseRef: "main",
    headSha: "abc1234",
    additions: 1,
    deletions: 1,
    checks: [],
    checksState: "none",
    mergeable: true,
    allowedMethods: ["merge", "squash"],
    defaultMethod: "squash",
    reviewedSha: null,
    blockers,
    fetchedAt: "2026-12-18T00:00:00Z",
  }
}

function memory(initial?: string) {
  const values = new Map<string, string>()
  if (initial) values.set("tracker.review-action", initial)
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

describe("blockerLabel", () => {
  test("is one short reason per blocker", () => {
    expect(blockerLabel({ code: "checks_pending", pending: 2, total: 5 })).toBe(
      "Checks rodando"
    )
    expect(
      blockerLabel({ code: "checks_failing", failing: ["CI / test"] })
    ).toBe("1 check falhando")
    expect(blockerLabel({ code: "checks_failing", failing: ["a", "b"] })).toBe(
      "2 checks falhando"
    )
    expect(blockerLabel({ code: "conflict", base: "main" })).toBe(
      "Conflito com main"
    )
    expect(
      blockerLabel({ code: "head_moved", reviewedSha: "a", headSha: "b" })
    ).toBe("PR mudou")
    expect(blockerLabel({ code: "draft" })).toBe("Rascunho")
  })
})

describe("blockerText", () => {
  test("says what is wrong and what to do", () => {
    expect(blockerText({ code: "checks_pending", pending: 2, total: 5 })).toBe(
      "2 de 5 checks ainda estão rodando. O merge libera quando terminarem."
    )
    expect(
      blockerText({ code: "checks_failing", failing: ["CI / test"] })
    ).toBe("CI / test falhou. Corrija no PR antes do merge.")
    expect(
      blockerText({
        code: "head_moved",
        reviewedSha: "a1b2c3d4e5f",
        headSha: "9f8e7d6c5b4",
      })
    ).toContain("a1b2c3d → 9f8e7d6")
  })
})

describe("leadBlocker", () => {
  test("skips the blockers about the person", () => {
    const blockers: PrBlocker[] = [
      { code: "not_connected" },
      { code: "conflict", base: "main" },
    ]
    expect(leadBlocker(blockers)).toEqual({ code: "conflict", base: "main" })
    expect(leadBlocker([{ code: "no_permission" }])).toBeNull()
  })
})

describe("mergeAccess", () => {
  test("is unavailable without a status or once the PR is merged or closed", () => {
    expect(mergeAccess(null)).toEqual({ kind: "unavailable" })
    expect(mergeAccess(status([], "merged"))).toEqual({ kind: "unavailable" })
    expect(mergeAccess(status([], "closed"))).toEqual({ kind: "unavailable" })
  })

  test("puts a missing permission before anything else", () => {
    expect(
      mergeAccess(status([{ code: "no_permission" }, { code: "draft" }]))
    ).toEqual({ kind: "no_permission" })
  })

  test("blocks on the PR's own reason, even before connecting", () => {
    const access = mergeAccess(
      status([{ code: "not_connected" }, { code: "draft" }])
    )
    expect(access).toEqual({
      kind: "blocked",
      blocker: { code: "draft" } satisfies PrBlockerOfPr,
    })
  })

  test("asks to connect when that is all that is missing", () => {
    expect(mergeAccess(status([{ code: "not_connected" }]))).toEqual({
      kind: "ready",
      connect: true,
    })
    expect(mergeAccess(status([]))).toEqual({ kind: "ready", connect: false })
  })
})

describe("mergeBlockReason", () => {
  test("a blocker and a missing permission speak first", () => {
    const blocker: PrBlockerOfPr = { code: "draft" }
    expect(mergeBlockReason({ kind: "blocked", blocker }, "squash")).toBe(
      blockerText(blocker)
    )
    expect(mergeBlockReason({ kind: "no_permission" }, "squash")).toBe(
      "Você não tem permissão para fazer merge."
    )
  })

  test("a repository that allows no method cannot be merged from here", () => {
    expect(mergeBlockReason({ kind: "ready", connect: false }, null)).toBe(
      NO_METHOD
    )
    expect(mergeBlockReason({ kind: "ready", connect: false }, "merge")).toBe(
      null
    )
  })
})

describe("shortcutIntent", () => {
  const press: ShortcutInput = {
    key: "Enter",
    metaKey: true,
    ctrlKey: false,
    shiftKey: false,
    repeat: false,
    defaultPrevented: false,
    composing: false,
    editable: false,
    returning: false,
    busy: false,
    locked: false,
    status: "review",
    mergeReady: true,
  }
  const intent = (over: Partial<ShortcutInput>) =>
    shortcutIntent({ ...press, ...over })

  test("⌘↵ approves and ⌘⇧↵ merges; an approved task merges on either", () => {
    expect(intent({})).toBe("approve")
    expect(intent({ ctrlKey: true, metaKey: false })).toBe("approve")
    expect(intent({ shiftKey: true })).toBe("merge")
    expect(intent({ status: "approved" })).toBe("merge")
  })

  test("merging needs the merge to be open", () => {
    expect(intent({ shiftKey: true, mergeReady: false })).toBeNull()
    expect(intent({ status: "approved", mergeReady: false })).toBeNull()
    expect(intent({ mergeReady: false })).toBe("approve")
  })

  test("nothing while an action is pending or right after one: no second press merges", () => {
    expect(intent({ busy: true })).toBeNull()
    expect(intent({ busy: true, status: "approved" })).toBeNull()
    expect(intent({ locked: true, status: "approved" })).toBeNull()
  })

  test("keeps out of typing, composition, repeats and other keys", () => {
    expect(intent({ editable: true })).toBeNull()
    expect(intent({ composing: true })).toBeNull()
    expect(intent({ repeat: true })).toBeNull()
    expect(intent({ returning: true })).toBeNull()
    expect(intent({ defaultPrevented: true })).toBeNull()
    expect(intent({ key: "a" })).toBeNull()
    expect(intent({ metaKey: false })).toBeNull()
    expect(intent({ status: "other" })).toBeNull()
  })
})

describe("methodFor", () => {
  const pr = status([])
  test("uses the pick when the repository allows it", () => {
    expect(methodFor(pr, "merge")).toBe("merge")
  })
  test("falls back to the default for a method that is no longer allowed", () => {
    expect(methodFor(pr, "rebase")).toBe("squash")
    expect(methodFor(pr, null)).toBe("squash")
  })
})

describe("mainLabel", () => {
  test("follows the status and the chosen action", () => {
    expect(mainLabel({ approved: true, action: "approve" })).toBe(
      "Fazer merge e concluir"
    )
    expect(mainLabel({ approved: false, action: "merge" })).toBe(
      "Aprovar e fazer merge"
    )
    expect(mainLabel({ approved: false, action: "approve" })).toBe("Aprovar")
  })
})

describe("checks", () => {
  test("formats how long a run took", () => {
    expect(formatDuration(48_000)).toBe("48 s")
    expect(formatDuration(72_000)).toBe("1 min 12 s")
    expect(formatDuration(120_000)).toBe("2 min")
    expect(formatDuration(null)).toBe("")
  })

  test("shows the state in words while there is no duration", () => {
    expect(
      checkDetail({ name: "x", state: "pending", durationMs: null, url: null })
    ).toBe("rodando")
    expect(
      checkDetail({ name: "x", state: "success", durationMs: 6000, url: null })
    ).toBe("6 s")
  })
})

describe("the remembered action", () => {
  test("defaults to merge", () => {
    expect(readReviewAction(memory())).toBe("merge")
  })

  test("remembers the last choice", () => {
    const store = memory()
    storeReviewAction("approve", store)
    expect(readReviewAction(store)).toBe("approve")
  })

  test("ignores a value it does not know", () => {
    expect(readReviewAction(memory("delete"))).toBe("merge")
  })

  test("survives a storage that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("blocked")
      },
    }
    expect(readReviewAction(broken)).toBe("merge")
    expect(() => storeReviewAction("approve", broken)).not.toThrow()
  })
})
