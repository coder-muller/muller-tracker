import { describe, expect, test } from "bun:test"

import { mergeFailure } from "@/lib/github/failure"
import {
  githubReturnOf,
  returnToOf,
  withoutGithubReturn,
} from "@/lib/github/return"

describe("githubReturnOf", () => {
  test("says what worked", () => {
    expect(githubReturnOf("?github=connected")).toEqual({
      kind: "success",
      message: "GitHub conectado",
    })
  })

  test("explains the reason of a failure", () => {
    const result = githubReturnOf("?github=error&reason=oauth_denied")
    expect(result?.kind).toBe("error")
    expect(result?.message).toContain("não autorizou")
  })

  test("falls back for a reason it does not know", () => {
    expect(githubReturnOf("?github=error&reason=zzz")?.message).toBe(
      "Não foi possível concluir com o GitHub."
    )
  })

  test("ignores a page that is not a return", () => {
    expect(githubReturnOf("?tab=activity")).toBeNull()
    expect(githubReturnOf("?github=banana")).toBeNull()
  })
})

describe("withoutGithubReturn", () => {
  test("drops only the GitHub params", () => {
    expect(withoutGithubReturn("/admin?tab=activity&github=configured")).toBe(
      "/admin?tab=activity"
    )
    expect(withoutGithubReturn("/account?github=error&reason=x#a")).toBe(
      "/account#a"
    )
  })
})

describe("returnToOf", () => {
  test("keeps the whole address when the API accepts it", () => {
    expect(
      returnToOf({ pathname: "/projects/TRA/27", search: "?a=1", hash: "" })
    ).toBe("/projects/TRA/27?a=1")
  })

  test("falls back to the path when the query is too long or odd", () => {
    expect(
      returnToOf({
        pathname: "/projects/TRA/27",
        search: `?q=${"x".repeat(250)}`,
        hash: "",
      })
    ).toBe("/projects/TRA/27")
    expect(
      returnToOf({ pathname: "/projects/TRA/27", search: "?q=ã", hash: "" })
    ).toBe("/projects/TRA/27")
  })
})

describe("mergeFailure", () => {
  test("shows GitHub's own sentence when it is the reason", () => {
    const failure = mergeFailure(
      "GITHUB_REFUSED",
      "Required status check is expected."
    )
    expect(failure.message).toBe(
      "O GitHub recusou o merge: Required status check is expected."
    )
    expect(failure.openPr).toBe(true)
  })

  test("reads GitHub again when the PR moved", () => {
    expect(mergeFailure("HEAD_MOVED", "x").refresh).toBe(true)
  })

  test("asks to reconnect when the token is gone", () => {
    const failure = mergeFailure("TOKEN_EXPIRED", "")
    expect(failure.reconnect).toBe(true)
    expect(failure.openPr).toBe(false)
  })
})
