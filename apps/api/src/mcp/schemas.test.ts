import { describe, expect, test } from "bun:test"

import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./instructions"
import { parseToolInput, statusesOf, toolInputs } from "./schemas"

describe("tool arguments", () => {
  test("every tool has a manual and an input shape", () => {
    expect(Object.keys(toolInputs).toSorted()).toEqual(
      Object.keys(TOOL_DESCRIPTIONS).toSorted()
    )
  })

  test("a task is a trimmed code or id", () => {
    const parsed = parseToolInput("claim_task", { task: "  CAL-14 " })
    expect(parsed.success && parsed.data.task).toBe("CAL-14")
    expect(parseToolInput("claim_task", {}).success).toBe(false)
    expect(parseToolInput("claim_task", { task: "   " }).success).toBe(false)
    expect(parseToolInput("claim_task", { task: "x".repeat(65) }).success).toBe(
      false
    )
  })

  test("list_tasks takes one status or several, and only real ones", () => {
    expect(parseToolInput("list_tasks", {}).success).toBe(true)
    expect(parseToolInput("list_tasks", { status: "review" }).success).toBe(
      true
    )
    expect(
      parseToolInput("list_tasks", { status: ["todo", "doing"], limit: 10 })
        .success
    ).toBe(true)
    expect(parseToolInput("list_tasks", { status: "waiting" }).success).toBe(
      false
    )
    expect(parseToolInput("list_tasks", { status: [] }).success).toBe(false)
    expect(parseToolInput("list_tasks", { limit: 101 }).success).toBe(false)
    expect(parseToolInput("list_tasks", { limit: 0 }).success).toBe(false)
  })

  test("statuses default to todo and are de-duplicated", () => {
    expect(statusesOf(undefined)).toEqual(["todo"])
    expect(statusesOf("review")).toEqual(["review"])
    expect(statusesOf(["todo", "todo", "doing"])).toEqual(["todo", "doing"])
  })

  test("a summary and a reason are required, a note and a PR are not", () => {
    expect(parseToolInput("submit_for_review", { task: "CAL-1" }).success).toBe(
      false
    )
    expect(
      parseToolInput("submit_for_review", { task: "CAL-1", summary: "ok" })
        .success
    ).toBe(true)
    expect(parseToolInput("release_task", { task: "CAL-1" }).success).toBe(
      false
    )
    expect(parseToolInput("heartbeat", { task: "CAL-1" }).success).toBe(true)
    expect(
      parseToolInput("heartbeat", { task: "CAL-1", note: "  " }).success
    ).toBe(false)
  })

  test("create_task needs a project and a title, and a known priority", () => {
    expect(
      parseToolInput("create_task", { project: "CAL", title: "x" }).success
    ).toBe(true)
    expect(parseToolInput("create_task", { project: "CAL" }).success).toBe(
      false
    )
    expect(
      parseToolInput("create_task", {
        project: "CAL",
        title: "x",
        priority: "asap",
      }).success
    ).toBe(false)
    expect(
      parseToolInput("create_task", {
        project: "CAL",
        title: "x".repeat(201),
      }).success
    ).toBe(false)
  })

  test("update_task takes a task and at least one field, and nothing else", () => {
    const title = parseToolInput("update_task", {
      task: "CAL-1",
      title: "  Novo título  ",
    })
    expect(title.success && title.data.title).toBe("Novo título")
    expect(
      parseToolInput("update_task", { task: "CAL-1", description: "" }).success
    ).toBe(true)
    expect(
      parseToolInput("update_task", { task: "CAL-1", priority: "urgent" })
        .success
    ).toBe(true)
    expect(parseToolInput("update_task", { task: "CAL-1" }).success).toBe(false)
    expect(
      parseToolInput("update_task", { task: "CAL-1", title: "   " }).success
    ).toBe(false)
    expect(
      parseToolInput("update_task", { task: "CAL-1", priority: "asap" }).success
    ).toBe(false)
    expect(
      parseToolInput("update_task", { task: "CAL-1", status: "done" }).success
    ).toBe(false)
    expect(
      parseToolInput("update_task", {
        task: "CAL-1",
        description: "x".repeat(20_001),
      }).success
    ).toBe(false)
  })
})

const image = (id: string, caption = "Tema escuro") => ({ id, caption })
const submit = (extra: Record<string, unknown>) =>
  parseToolInput("submit_for_review", {
    task: "CAL-1",
    summary: "ok",
    ...extra,
  })
const upload = (args: Record<string, unknown>) =>
  parseToolInput("upload_delivery_image", { task: "CAL-1", ...args })

describe("a delivery's arguments", () => {
  test("an old call with only a summary still parses", () => {
    expect(submit({}).success).toBe(true)
  })

  test("takes what was verified, what was not, notes and captioned images", () => {
    const parsed = submit({
      verified: ["Desktop"],
      not_verified: ["Aparelho real"],
      notes: "Usei inert.",
      images: [image("a.png"), image("b.webp", "Celular")],
    })
    expect(parsed.success).toBe(true)
  })

  test("every image needs a caption, an id used once, and at most six", () => {
    expect(submit({ images: [{ id: "a.png" }] }).success).toBe(false)
    expect(submit({ images: [image("a.png", "  ")] }).success).toBe(false)
    expect(submit({ images: [image("a.png"), image("a.png")] }).success).toBe(
      false
    )
    const seven = Array.from({ length: 7 }, (_, index) => image(`${index}.png`))
    expect(submit({ images: seven }).success).toBe(false)
    expect(submit({ images: seven.slice(0, 6) }).success).toBe(true)
  })

  test("the upload tool names the type and size, within the screenshot limits", () => {
    expect(upload({ contentType: "image/png", size: 1000 }).success).toBe(true)
    expect(upload({ contentType: "image/gif", size: 1000 }).success).toBe(false)
    expect(upload({ contentType: "image/png", size: 0 }).success).toBe(false)
    expect(
      upload({ contentType: "image/png", size: 11 * 1024 * 1024 }).success
    ).toBe(false)
  })

  test("attaching later needs at least one image", () => {
    expect(
      parseToolInput("attach_delivery_images", { task: "CAL-1", images: [] })
        .success
    ).toBe(false)
  })
})

describe("the manual", () => {
  const text = Object.values(TOOL_DESCRIPTIONS).join("\n")

  test("says a claim is a 30-minute lease and to signal every ~10 minutes", () => {
    expect(TOOL_DESCRIPTIONS.claim_task).toContain("30-MINUTE LEASE")
    expect(TOOL_DESCRIPTIONS.claim_task).toContain("every ~10 minutes")
    expect(TOOL_DESCRIPTIONS.heartbeat).toContain("every ~10 minutes")
    expect(TOOL_DESCRIPTIONS.claim_task).toContain('"A fazer"')
  })

  test("sends the agent to read returned comments, and to link a PR before submitting", () => {
    expect(TOOL_DESCRIPTIONS.get_task).toContain("REVIEW FEEDBACK")
    expect(TOOL_DESCRIPTIONS.submit_for_review).toContain("link_pr")
    expect(TOOL_DESCRIPTIONS.complete_task).toContain("merged")
    expect(text).not.toContain("TODO")
  })

  test("asks for screenshots whenever the change is visible, and for what was verified", () => {
    for (const description of [
      TOOL_DESCRIPTIONS.submit_for_review,
      TOOL_DESCRIPTIONS.upload_delivery_image,
    ]) {
      expect(description).toContain("screenshot")
      expect(description).toContain("light and dark")
    }
    expect(TOOL_DESCRIPTIONS.submit_for_review).toContain("not_verified")
    expect(TOOL_DESCRIPTIONS.upload_delivery_image).toContain(
      '-H "content-type: image/png" -H "if-none-match: *" --data-binary @shot.png'
    )
    expect(SERVER_INSTRUCTIONS).toContain("WHENEVER THE CHANGE IS VISIBLE")
    expect(SERVER_INSTRUCTIONS).toContain("caption")
    expect(SERVER_INSTRUCTIONS).toContain("what you could not")
  })

  test("update_task edits only the fields given, and never the claim", () => {
    expect(TOOL_DESCRIPTIONS.update_task).toContain("does not renew the lease")
    expect(TOOL_DESCRIPTIONS.update_task).toContain("Status, claim")
  })
})
