import { describe, expect, test } from "bun:test"

import { compileQuery, findMatch, fold, matchesQuery } from "@/lib/tasks/query"

const hit = (title: string, code: string, raw: string) =>
  matchesQuery(title, code, compileQuery(raw))

describe("fold", () => {
  test("drops accents and case, composed or not", () => {
    expect(fold("Ação")).toBe("acao")
    expect(fold("a̧ão")).toBe("aao")
    expect(fold("ÀÉÎÕÜ")).toBe("aeiou")
  })
})

describe("matching a task", () => {
  test("title: accents and case do not matter, either way", () => {
    expect(hit("Revisar a ação do botão", "TRA-1", "acao")).toBe(true)
    expect(hit("Revisar a acao do botao", "TRA-1", "AÇÃO")).toBe(true)
    expect(hit("Revisar a ação do botão", "TRA-1", "botão")).toBe(true)
    expect(hit("Revisar a ação do botão", "TRA-1", "banana")).toBe(false)
  })

  test("title: a phrase keeps its spaces", () => {
    expect(hit("Melhorar UI dos toasts", "TRA-19", "ui dos")).toBe(true)
    expect(hit("Melhorar UI dos toasts", "TRA-19", "ui  dos")).toBe(false)
  })

  test("code: every way of writing it finds it", () => {
    for (const raw of ["TRA-5", "tra-5", "tra5", "tra 5", "TRA 5", " tra-5 "]) {
      expect(hit("Qualquer título", "TRA-5", raw)).toBe(true)
    }
  })

  test("code: a number is not another task's number", () => {
    expect(hit("Qualquer título", "TRA-15", "tra 5")).toBe(false)
    expect(hit("Qualquer título", "TRA-5", "tra 15")).toBe(false)
    expect(hit("Qualquer título", "CAL-5", "tra 5")).toBe(false)
  })

  test("code: a bare prefix or a bare number is enough", () => {
    expect(hit("Qualquer título", "TRA-26", "tra")).toBe(true)
    expect(hit("Qualquer título", "TRA-26", "26")).toBe(true)
  })

  test("nothing to search matches everything", () => {
    expect(compileQuery("")).toBeNull()
    expect(compileQuery("   ")).toBeNull()
    expect(hit("Qualquer título", "TRA-5", "")).toBe(true)
    expect(hit("Qualquer título", "TRA-5", "  ")).toBe(true)
  })

  test("only separators match no code, and are no query either", () => {
    expect(hit("Sem hífen", "TRA-5", "-")).toBe(false)
    expect(hit("Com-hífen", "TRA-5", "-")).toBe(true)
  })

  test("a task still being created has no code to answer to", () => {
    expect(hit("Nova tarefa", "", "tra")).toBe(false)
    expect(hit("Nova tarefa", "", "nova")).toBe(true)
  })
})

describe("finding the match", () => {
  const slice = (text: string, range: readonly [number, number] | null) =>
    range ? text.slice(range[0], range[1]) : null

  test("marks the typed text as the title wrote it", () => {
    const title = "Melhorar a Ação do botão"
    expect(slice(title, findMatch(title, "acao"))).toBe("Ação")
    expect(slice(title, findMatch(title, "BOTAO"))).toBe("botão")
    expect(findMatch(title, "xyz")).toBeNull()
  })

  test("finds the first match only", () => {
    expect(findMatch("aba aba", "ab")).toEqual([0, 2])
  })

  test("a decomposed accent stays with its letter", () => {
    const title = "a̧ão x"
    expect(slice(title, findMatch(title, "aao"))).toBe("a̧ão")
    const accented = "cáfe"
    expect(slice(accented, findMatch(accented, "ca"))).toBe("cá")
  })

  test("code: marks the whole code however it was typed", () => {
    for (const raw of ["tra-5", "tra 5", "TRA5"]) {
      expect(slice("TRA-5", findMatch("TRA-5", raw, true))).toBe("TRA-5")
    }
    expect(slice("TRA-26", findMatch("TRA-26", "ra 2", true))).toBe("RA-2")
    expect(findMatch("TRA-15", "tra 5", true)).toBeNull()
  })

  test("nothing typed marks nothing", () => {
    expect(findMatch("TRA-5", "", true)).toBeNull()
    expect(findMatch("Título", "   ")).toBeNull()
  })
})
