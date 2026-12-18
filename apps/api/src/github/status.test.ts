import { describe, expect, test } from "bun:test"

import {
  mapCheckRun,
  mapCommitStatus,
  mapPull,
  parsePrUrl,
  prStateOf,
  toPrStatus,
} from "./status"

describe("pull request url", () => {
  test("splits a canonical one, refuses the rest", () => {
    expect(parsePrUrl("https://github.com/acme/app/pull/12")).toEqual({
      owner: "acme",
      repo: "app",
      number: 12,
    })
    expect(parsePrUrl("https://github.com/acme/app/issues/12")).toBeNull()
    expect(parsePrUrl("https://github.com/../app/pull/12")).toBeNull()
    expect(parsePrUrl("https://github.com/acme/../pull/12")).toBeNull()
    expect(parsePrUrl("https://github.com/ac me/app/pull/12")).toBeNull()
    expect(parsePrUrl(null)).toBeNull()
  })
})

describe("check runs", () => {
  test("only a completed run has a verdict", () => {
    const base = { name: "ci", html_url: "https://x/y" }
    expect(mapCheckRun({ ...base, status: "in_progress" })?.state).toBe(
      "pending"
    )
    expect(mapCheckRun({ ...base, status: "queued" })?.state).toBe("pending")
    for (const [conclusion, state] of [
      ["success", "success"],
      ["failure", "failure"],
      ["timed_out", "failure"],
      ["cancelled", "failure"],
      ["action_required", "failure"],
      ["neutral", "neutral"],
      ["stale", "neutral"],
      ["skipped", "skipped"],
    ] as const) {
      expect(
        mapCheckRun({ ...base, status: "completed", conclusion })?.state
      ).toBe(state)
    }
  })

  test("the duration comes from its timestamps", () => {
    expect(
      mapCheckRun({
        name: "ci",
        status: "completed",
        conclusion: "success",
        started_at: "2026-01-01T00:00:00Z",
        completed_at: "2026-01-01T00:01:30Z",
        html_url: "https://x/y",
      })
    ).toEqual({
      name: "ci",
      state: "success",
      durationMs: 90_000,
      url: "https://x/y",
    })
    expect(mapCheckRun({ status: "completed" })).toBeNull()
  })

  test("commit statuses: error is a failure", () => {
    expect(mapCommitStatus({ context: "deploy", state: "error" })?.state).toBe(
      "failure"
    )
    expect(
      mapCommitStatus({ context: "deploy", state: "pending" })?.state
    ).toBe("pending")
    expect(
      mapCommitStatus({ context: "deploy", state: "success", target_url: "u" })
    ).toEqual({ name: "deploy", state: "success", durationMs: null, url: "u" })
  })
})

describe("pull request state and status", () => {
  test("merged beats closed beats draft", () => {
    expect(prStateOf({ state: "closed", merged: true })).toBe("merged")
    expect(prStateOf({ state: "closed", merged: false })).toBe("closed")
    expect(prStateOf({ state: "open", draft: true })).toBe("draft")
    expect(prStateOf({ state: "open", draft: false })).toBe("open")
  })

  const pull = {
    title: "Add it",
    state: "open",
    mergeable: null,
    additions: 10,
    deletions: 2,
    head: { sha: "abc", ref: "feat/x" },
    base: { ref: "main" },
  }
  const ref = { owner: "acme", repo: "app", number: 3 }

  test("maps a pull into the data and then the viewer's status", () => {
    const data = mapPull(ref, pull, [], ["squash", "rebase"], new Date(0))
    expect(data).toMatchObject({
      url: "https://github.com/acme/app/pull/3",
      title: "Add it",
      state: "open",
      headRef: "feat/x",
      baseRef: "main",
      headSha: "abc",
      mergeCommitSha: null,
      additions: 10,
      deletions: 2,
      mergeable: null,
      fetchedAt: "1970-01-01T00:00:00.000Z",
    })
    if (!data) throw new Error("no data")
    const status = toPrStatus(data, {
      workspaceMethod: "merge",
      reviewedSha: "old",
      connected: false,
      canMerge: true,
    })
    expect(status.defaultMethod).toBe("squash")
    expect(status.checksState).toBe("none")
    expect(status.reviewedSha).toBe("old")
    expect(status.blockers.map((blocker) => blocker.code)).toEqual([
      "not_connected",
      "head_moved",
    ])
  })

  test("a pull without a head is unusable", () => {
    expect(mapPull(ref, { title: "x" }, [], [], new Date())).toBeNull()
  })
})
