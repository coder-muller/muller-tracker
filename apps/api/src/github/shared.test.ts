import { describe, expect, test } from "bun:test"

import {
  allowedMethodsOf,
  blockersOf,
  checksStateOf,
  defaultMethodOf,
  mergeNote,
  type BlockerInput,
  type PrCheck,
} from "./shared"

const check = (name: string, state: PrCheck["state"]): PrCheck => ({
  name,
  state,
  durationMs: null,
  url: null,
})

const ready: BlockerInput = {
  state: "open",
  checks: [check("build", "success")],
  mergeable: true,
  baseRef: "main",
  headSha: "aaa",
  reviewedSha: "aaa",
  connected: true,
  canMerge: true,
}

describe("blockers", () => {
  test("a clean pull request has none", () => {
    expect(blockersOf(ready)).toEqual([])
    expect(blockersOf({ ...ready, checks: [], reviewedSha: null })).toEqual([])
  })

  test("pending and failing checks say which and how many", () => {
    const checks = [
      check("lint", "failure"),
      check("test", "pending"),
      check("build", "success"),
      check("e2e", "pending"),
      check("types", "failure"),
    ]
    expect(blockersOf({ ...ready, checks })).toEqual([
      { code: "checks_failing", failing: ["lint", "types"] },
      { code: "checks_pending", pending: 2, total: 5 },
    ])
  })

  test("neutral and skipped checks never block", () => {
    expect(
      blockersOf({
        ...ready,
        checks: [check("a", "neutral"), check("b", "skipped")],
      })
    ).toEqual([])
  })

  test("conflict, moved head and draft", () => {
    expect(
      blockersOf({ ...ready, mergeable: false, baseRef: "develop" })
    ).toEqual([{ code: "conflict", base: "develop" }])
    expect(blockersOf({ ...ready, mergeable: null })).toEqual([])
    expect(blockersOf({ ...ready, headSha: "bbb" })).toEqual([
      { code: "head_moved", reviewedSha: "aaa", headSha: "bbb" },
    ])
    expect(blockersOf({ ...ready, reviewedSha: null, headSha: "bbb" })).toEqual(
      []
    )
    expect(blockersOf({ ...ready, state: "draft" })).toEqual([
      { code: "draft" },
    ])
  })

  test("the viewer's own limits come first", () => {
    expect(
      blockersOf({
        ...ready,
        connected: false,
        canMerge: false,
        state: "draft",
      })
    ).toEqual([
      { code: "no_permission" },
      { code: "not_connected" },
      { code: "draft" },
    ])
  })

  test("a merged or closed pull request has nothing to block", () => {
    for (const state of ["merged", "closed"] as const) {
      expect(
        blockersOf({
          ...ready,
          state,
          canMerge: false,
          checks: [check("x", "failure")],
        })
      ).toEqual([])
    }
  })
})

describe("checks state", () => {
  test("failure wins over pending, nothing is none", () => {
    expect(checksStateOf([])).toBe("none")
    expect(checksStateOf([check("a", "pending"), check("b", "failure")])).toBe(
      "failure"
    )
    expect(checksStateOf([check("a", "pending"), check("b", "success")])).toBe(
      "pending"
    )
    expect(checksStateOf([check("a", "success"), check("b", "skipped")])).toBe(
      "success"
    )
  })
})

describe("merge methods", () => {
  test("follow the repository's allow flags, in catalog order", () => {
    expect(allowedMethodsOf({})).toEqual(["merge", "squash", "rebase"])
    expect(
      allowedMethodsOf({
        allow_merge_commit: false,
        allow_squash_merge: true,
        allow_rebase_merge: true,
      })
    ).toEqual(["squash", "rebase"])
    expect(
      allowedMethodsOf({
        allow_merge_commit: false,
        allow_squash_merge: false,
        allow_rebase_merge: false,
      })
    ).toEqual([])
  })

  test("the default is the workspace's method when allowed, else the first allowed", () => {
    expect(defaultMethodOf(["merge", "squash"], "squash")).toBe("squash")
    expect(defaultMethodOf(["merge", "rebase"], "squash")).toBe("merge")
    expect(defaultMethodOf([], "squash")).toBeNull()
  })

  test("the history line", () => {
    expect(mergeNote(12, "squash", "abcdef0123456")).toBe(
      "fez merge do PR #12 (squash, abcdef0)"
    )
  })
})
