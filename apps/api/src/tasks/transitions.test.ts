import { describe, expect, test } from "bun:test"

import { TASK_STATUSES } from "./shared"
import { canDo, canMove, whyNot } from "./transitions"

describe("what an agent may do", () => {
  test("claim, submit, release and complete are the only moves", () => {
    const moves = TASK_STATUSES.flatMap((from) =>
      TASK_STATUSES.filter((to) => canMove(from, to, "agent")).map(
        (to) => `${from}>${to}`
      )
    )
    expect(moves).toEqual([
      "todo>doing",
      "doing>todo",
      "doing>review",
      "approved>done",
    ])
  })

  test("an agent never approves or returns work", () => {
    expect(canMove("review", "approved", "agent")).toBe(false)
    expect(canMove("review", "todo", "agent")).toBe(false)
    expect(canMove("approved", "todo", "agent")).toBe(false)
  })
})

describe("what a person may do", () => {
  test("any status by hand, except staying where it is", () => {
    for (const from of TASK_STATUSES) {
      for (const to of TASK_STATUSES) {
        expect(canMove(from, to, "person")).toBe(from !== to)
      }
    }
  })

  test("approve, return and complete follow their own rule", () => {
    expect(canDo("approve", "review")).toBe(true)
    expect(canDo("approve", "todo")).toBe(false)
    expect(canDo("return", "approved")).toBe(true)
    expect(canDo("return", "doing")).toBe(false)
    expect(canDo("complete", "approved")).toBe(true)
    expect(canDo("complete", "review")).toBe(false)
  })

  test("explains what does not fit", () => {
    expect(whyNot("approve", "todo")).toContain("A fazer")
    expect(whyNot("complete", "review")).toContain("approved")
  })
})
