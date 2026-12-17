import { describe, expect, test } from "bun:test"

import { AUDIT_ACTIONS, type WireAuditEntry } from "api/audit-shared"

import {
  describeAudit,
  describeChanges,
  describeFacts,
  describeParties,
  formatStamp,
  groupAuditByDay,
  sentenceText,
} from "./copy"

// Saturday 2026-12-05, 15:00 local: "now" of every test.
const NOW = new Date(2026, 11, 5, 15, 0)

const ana = { id: "u1", name: "Ana Souza", image: null }

function entry(partial: Partial<WireAuditEntry> = {}): WireAuditEntry {
  return {
    id: "a1",
    action: "member.remove",
    domain: "member",
    risk: "high",
    at: NOW.toISOString(),
    actor: ana,
    target: { id: "m1", label: "Bruno Lima" },
    details: {},
    hasData: false,
    ...partial,
  }
}

describe("describeAudit", () => {
  test("reads as actor, verb and target", () => {
    const sentence = describeAudit(entry(), null)
    expect(sentence).toEqual({
      actor: "Ana Souza",
      verb: "removeu",
      target: "Bruno Lima",
    })
    expect(sentenceText(sentence)).toBe("Ana Souza removeu Bruno Lima")
  })

  test("the viewer is Você; a gone person is Alguém", () => {
    expect(describeAudit(entry(), "u1").actor).toBe("Você")
    expect(describeAudit(entry({ actor: null }), "u1").actor).toBe("Alguém")
  })

  test("an action with no target has none in the sentence", () => {
    const sentence = describeAudit(
      entry({ action: "member.join", target: null }),
      null
    )
    expect(sentenceText(sentence)).toBe("Ana Souza entrou no workspace")
  })

  test("a refused invitation leaves out the person's own e-mail", () => {
    const sentence = describeAudit(
      entry({
        action: "invitation.reject",
        target: { id: "i1", label: "ana@example.com" },
      }),
      null
    )
    expect(sentenceText(sentence)).toBe("Ana Souza recusou o convite")
  })

  test("every action of the catalog has its own verb", () => {
    for (const action of Object.keys(AUDIT_ACTIONS)) {
      const { verb } = describeAudit(entry({ action }), null)
      expect(verb).not.toBe("fez uma alteração")
    }
  })

  test("a task action reads for a person and for an agent", () => {
    const target = { id: "t1", label: "TRA-3 Corrigir o login" }
    expect(
      sentenceText(
        describeAudit(entry({ action: "task.create", target }), "u1")
      )
    ).toBe("Você criou a tarefa TRA-3 Corrigir o login")
    const claude = {
      id: null,
      name: "Claude",
      image: null,
      agent: { keyId: "k1", avatar: null },
    }
    expect(
      sentenceText(
        describeAudit(
          entry({ action: "task.submit", actor: claude, target }),
          "u1"
        )
      )
    ).toBe("Claude enviou para revisão a tarefa TRA-3 Corrigir o login")
  })

  test("a task's changes read in pt-BR, with the code as a fact", () => {
    const details = {
      note: "TRA-3",
      changes: [
        { field: "status", from: "review", to: "approved" },
        { field: "priority", from: "none", to: "high" },
        {
          field: "pr",
          from: null,
          to: "https://github.com/a/b/pull/12",
        },
        { field: "description" },
      ],
    } as const
    expect(describeChanges({ changes: [...details.changes] })).toEqual([
      { kind: "swap", label: "Status", from: "Para revisar", to: "Aprovado" },
      {
        kind: "swap",
        label: "Prioridade",
        from: "Sem prioridade",
        to: "Alta",
      },
      { kind: "swap", label: "PR", from: "Nenhum", to: "#12" },
      { kind: "note", label: "Descrição", text: "Alterada" },
    ])
    expect(
      describeFacts({
        action: "task.update",
        target: null,
        details: { note: "TRA-3" },
      })
    ).toEqual([{ label: "Código", value: "TRA-3" }])
  })

  test("an unknown action still reads", () => {
    const sentence = describeAudit(entry({ action: "robot.explode" }), null)
    expect(sentenceText(sentence)).toBe(
      "Ana Souza fez uma alteração Bruno Lima"
    )
  })
})

function at(day: number, hour: number) {
  return new Date(2026, 11, day, hour).toISOString()
}

describe("groupAuditByDay", () => {
  test("splits by local day, newest first, with the app's day labels", () => {
    const days = groupAuditByDay(
      [
        entry({ id: "1", at: at(5, 14) }),
        entry({ id: "2", at: at(5, 9) }),
        entry({ id: "3", at: at(4, 18) }),
        entry({ id: "4", at: at(1, 8) }),
      ],
      NOW
    )
    expect(days.map((day) => day.label)).toEqual([
      "Hoje",
      "Ontem",
      "ter., 1 de dez.",
    ])
    expect(days.map((day) => day.entries.map((item) => item.id))).toEqual([
      ["1", "2"],
      ["3"],
      ["4"],
    ])
  })

  test("another year shows the year", () => {
    const [day] = groupAuditByDay(
      [entry({ at: new Date(2025, 2, 3, 10).toISOString() })],
      NOW
    )
    expect(day?.label).toContain("2025")
  })
})

describe("formatStamp", () => {
  test("the full date, to the second", () => {
    const text = formatStamp(new Date(2026, 11, 5, 14, 32, 8))
    expect(text).toContain("5 de dezembro de 2026")
    expect(text.endsWith(", 14:32:08")).toBe(true)
  })
})

describe("describeChanges", () => {
  test("a rename and a logo", () => {
    expect(
      describeChanges({
        changes: [
          { field: "name", from: "Time", to: "Time Produto" },
          { field: "logo", from: null, to: "x" },
          { field: "logo", from: "x", to: "y" },
          { field: "logo", from: "y", to: null },
        ],
      })
    ).toEqual([
      { kind: "swap", label: "Nome", from: "Time", to: "Time Produto" },
      { kind: "note", label: "Logo", text: "Adicionado" },
      { kind: "note", label: "Logo", text: "Trocado" },
      { kind: "note", label: "Logo", text: "Removido" },
    ])
  })

  test("a mark change names both marks", () => {
    expect(
      describeChanges({
        changes: [
          {
            field: "mark",
            from: { shape: "anel", palette: "espectro" },
            to: { shape: "elos", palette: "grafite" },
          },
        ],
      })
    ).toEqual([
      {
        kind: "swap",
        label: "Marca",
        from: "Anel · Espectro",
        to: "Elos · Grafite",
      },
    ])
  })

  test("a missing side reads as Nenhum", () => {
    expect(
      describeChanges({
        changes: [{ field: "label", from: null, to: "Líder" }],
      })
    ).toEqual([
      { kind: "swap", label: "Nome exibido", from: "Nenhum", to: "Líder" },
    ])
  })

  test("permissions use the editor's names, unknown ones stay raw", () => {
    const [view] = describeChanges({
      changes: [
        {
          field: "permissions",
          added: ["audit.read", "robot.explode"],
          removed: [],
        },
      ],
    })
    expect(view?.kind).toBe("list")
    if (view?.kind !== "list") return
    expect(view.label).toBe("Permissões")
    expect(view.added).toContain("robot.explode")
    expect(view.added).not.toContain("audit.read")
    expect(view.removed).toEqual([])
  })
})

describe("describeFacts", () => {
  test("a refused invitation shows the address the sentence left out", () => {
    expect(
      describeFacts({
        action: "invitation.reject",
        target: { id: "i1", label: "ana@example.com" },
        details: {},
      })
    ).toEqual([{ label: "E-mail", value: "ana@example.com" }])
  })

  test("the access, a note and a count", () => {
    expect(
      describeFacts({
        action: "member.join",
        target: null,
        details: { accessPreset: "full", note: "left", count: 12345 },
      })
    ).toEqual([
      { label: "Acesso", value: "Acesso total" },
      { label: "Depois", value: "Saiu do workspace" },
      { label: "Quantidade", value: "12.345" },
    ])
  })

  test("an invitation e-mail is not repeated", () => {
    expect(
      describeFacts({
        action: "invitation.create",
        target: { id: "i1", label: "ana@example.com" },
        details: { email: "ana@example.com" },
      })
    ).toEqual([])
  })
})

describe("worst-case data", () => {
  test("a nameless actor or target still reads", () => {
    const sentence = describeAudit(
      entry({ actor: { id: null, name: "  ", image: null }, target: null }),
      null
    )
    expect(sentenceText(sentence)).toBe("Alguém removeu")
    expect(
      describeParties(
        entry({ actor: { id: null, name: "", image: null }, target: null })
      )
    ).toEqual([{ label: "Pessoa", value: "Não identificada" }])
  })

  test("a malformed change does not throw", () => {
    expect(
      describeChanges({
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a field only a newer server knows
        changes: [{ field: "robot" } as never],
      })
    ).toEqual([])
  })
})
