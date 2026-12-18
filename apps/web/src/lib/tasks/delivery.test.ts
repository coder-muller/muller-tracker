import { describe, expect, test } from "bun:test"

import {
  changesLabel,
  countChanges,
  defaultOpen,
  deliveredWhen,
  deliverySummary,
  imagesLabel,
  roundDate,
  roundLabel,
} from "./delivery"

describe("labels", () => {
  test("round, changes and images agree in number", () => {
    expect(roundLabel(2)).toBe("2ª entrega")
    expect(changesLabel(1)).toBe("1 mudança")
    expect(changesLabel(4)).toBe("4 mudanças")
    expect(imagesLabel(1)).toBe("1 imagem")
    expect(imagesLabel(5)).toBe("5 imagens")
  })

  test("the header summary leaves the images out when there are none", () => {
    expect(deliverySummary("- a\n- b", 0)).toBe("2 mudanças")
    expect(deliverySummary("- a\n- b\n- c\n- d", 5)).toBe(
      "4 mudanças, 5 imagens"
    )
    expect(deliverySummary("- a", 1)).toBe("1 mudança, 1 imagem")
  })
})

describe("counting changes", () => {
  test("counts list items, bulleted or numbered", () => {
    expect(countChanges("- a\n* b\n+ c")).toBe(3)
    expect(countChanges("1. a\n2) b")).toBe(2)
    expect(countChanges("  - indented a\n  - indented b")).toBe(2)
  })

  test("a summary in prose is one change, and so is an empty one", () => {
    expect(countChanges("Corrigi o fuso e adicionei testes.")).toBe(1)
    expect(countChanges("")).toBe(1)
  })

  test("ignores what looks like a list inside a code block or a dash alone", () => {
    expect(countChanges("Antes:\n```\n- a\n- b\n```\n- c")).toBe(1)
    expect(countChanges("-\n- real")).toBe(1)
    expect(countChanges("---\ntexto")).toBe(1)
  })
})

describe("the default state", () => {
  test("is open while in review and closed once decided", () => {
    expect(defaultOpen("review")).toBe(true)
    for (const status of ["todo", "doing", "approved", "done"] as const) {
      expect(defaultOpen(status)).toBe(false)
    }
  })
})

describe("dates", () => {
  const now = new Date(2026, 11, 18, 15, 0)

  test("an earlier round says today, yesterday or the date, with the time", () => {
    expect(roundDate(new Date(2026, 11, 18, 9, 12).toISOString(), now)).toBe(
      "hoje 09:12"
    )
    expect(roundDate(new Date(2026, 11, 17, 18, 40).toISOString(), now)).toBe(
      "ontem 18:40"
    )
    expect(roundDate(new Date(2026, 11, 3, 8, 5).toISOString(), now)).toMatch(
      /^3 de dez\.? 08:05$/
    )
    expect(roundDate("nope", now)).toBe("")
  })

  test("a calendar day, not 24 hours: 23:50 last night is yesterday", () => {
    expect(roundDate(new Date(2026, 11, 17, 23, 50).toISOString(), now)).toBe(
      "ontem 23:50"
    )
  })

  test("a date after 'entregou para revisão,' reads with em", () => {
    expect(deliveredWhen("há 12 min")).toBe("há 12 min")
    expect(deliveredWhen("agora")).toBe("agora")
    expect(deliveredWhen("ontem")).toBe("ontem")
    expect(deliveredWhen("3 de dez.")).toBe("em 3 de dez.")
  })
})
