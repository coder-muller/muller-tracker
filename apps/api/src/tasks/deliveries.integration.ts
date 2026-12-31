/* oxlint-disable eslint/no-await-in-loop -- steps are sequential on purpose */
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test"

import { eq } from "drizzle-orm"

import { startStorage, storage } from "../images/storage.fake"
import { app } from "../app"
import { getDb } from "../db"
import { tasks } from "../db/schema"
import {
  addTestMember,
  createTestWorkspace,
  read,
  removeTestMembers,
  type TestMember,
  type TestWorkspace,
} from "./integration-support"
import type {
  CreatedAgentKey,
  TaskDetail,
  TaskRow,
  WireProject,
} from "./shared"

/**
 * A review request is a delivery: the agent uploads screenshots with a signed
 * URL (to a storage in memory), submits with them, and the task detail returns
 * the delivery. Also: the reminder when there are none, attaching afterwards,
 * rounds after a return, and who may see it.
 */
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
  ),
  (char) => char.charCodeAt(0)
)

setDefaultTimeout(60_000)

let stopStorage: () => Promise<void>
let ws: TestWorkspace
let alpha: WireProject
let beta: WireProject
let agent: CreatedAgentKey
let other: CreatedAgentKey
/** Sees Alpha only. */
let limited: TestMember
let nextId = 1

type Rpc = {
  result?: { content?: { type: string; text?: string }[]; isError?: boolean }
}

beforeAll(async () => {
  stopStorage = await startStorage()
  ws = await createTestWorkspace("deliv")
  const project = async (name: string, key: string) =>
    (
      await read<{ project: WireProject }>(
        await ws.call("POST", "/workspaces/projects", { name, key })
      )
    ).project
  alpha = await project("Alpha", "ALP")
  beta = await project("Beta", "BET")
  const make = async (name: string) =>
    (
      await read<{ key: CreatedAgentKey }>(
        await ws.call("POST", "/workspaces/agents/keys", { name })
      )
    ).key
  agent = await make("Claude no Mac")
  other = await make("Codex no servidor")
  limited = await addTestMember(ws, "limited", {
    permissions: { audit: ["read"] },
    projectIds: [alpha.id],
  })
})
afterAll(async () => {
  await removeTestMembers(limited)
  await ws.cleanup()
  await stopStorage()
})

async function tool(key: string, name: string, args: Record<string, unknown>) {
  const res = await app.request("/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  })
  expect(res.status).toBe(200)
  const result = (await read<Rpc>(res)).result
  return {
    isError: result?.isError === true,
    text: result?.content?.find((part) => part.type === "text")?.text ?? "",
  }
}

/** Asks for a slot, PUTs a real PNG with the headers it names, returns the id. */
async function upload(key: string, code: string) {
  const slot = await tool(key, "upload_delivery_image", {
    task: code,
    contentType: "image/png",
    size: PNG.byteLength,
  })
  expect(slot.isError).toBe(false)
  const id = /^id: (\S+)$/m.exec(slot.text)?.[1] ?? ""
  const url = /^url: (\S+)$/m.exec(slot.text)?.[1] ?? ""
  expect(id).toMatch(/\.png$/)
  // The command it gives has every header the storage asks for.
  const command = /^curl .*$/m.exec(slot.text)?.[0] ?? ""
  const headers = [...command.matchAll(/-H "([^:]+): ([^"]+)"/g)].map(
    ([, name = "", value = ""]) => [name, value]
  )
  expect(command).toEndWith(`"${url}"`)
  const put = await fetch(url, {
    method: "PUT",
    headers: Object.fromEntries(headers),
    body: PNG,
  })
  expect(put.status).toBe(200)
  return id
}

async function newTask(project: WireProject, title: string) {
  const res = await ws.call("POST", "/workspaces/tasks", {
    projectId: project.id,
    title,
  })
  return (await read<{ task: TaskRow; code: string }>(res)).code
}

async function working(key: string, code: string) {
  expect((await tool(key, "claim_task", { task: code })).isError).toBe(false)
  expect(
    (
      await tool(key, "link_pr", {
        task: code,
        url: "https://github.com/acme/app/pull/7",
      })
    ).isError
  ).toBe(false)
}

const detail = async (
  code: string,
  who: { call: TestWorkspace["call"] } = ws
) =>
  (
    await read<{ task: TaskDetail }>(
      await who.call("GET", `/workspaces/tasks/${code}`)
    )
  ).task

describe("a delivery with screenshots", () => {
  test("uploads, submits with captions and shows up in the task detail", async () => {
    const code = await newTask(alpha, "Com prints")
    await working(agent.key, code)
    const first = await upload(agent.key, code)
    const second = await upload(agent.key, code)

    const submitted = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "- Novo **cartão** de entrega",
      verified: ["Desktop e celular", "bun run check"],
      not_verified: ["Aparelho real"],
      notes: "Usei `inert` no corpo.",
      images: [
        { id: first, caption: "Desktop, tema claro" },
        { id: second, caption: "Celular, 390px" },
      ],
    })
    expect(submitted.isError).toBe(false)
    expect(submitted.text).toContain("Para revisar")
    // With images there is nothing to remind.
    expect(submitted.text).not.toContain("Reminder")

    const task = await detail(code)
    expect(task.status).toBe("review")
    expect(task.earlierDeliveries).toEqual([])
    expect(task.delivery).toMatchObject({
      round: 1,
      agentName: "Claude no Mac",
      summary: "- Novo **cartão** de entrega",
      verified: ["Desktop e celular", "bun run check"],
      notVerified: ["Aparelho real"],
      notes: "Usei `inert` no corpo.",
    })
    expect(task.delivery?.images).toHaveLength(2)
    expect(task.delivery?.images[0]).toMatchObject({
      caption: "Desktop, tema claro",
      width: 1,
      height: 1,
    })
    expect(task.delivery?.images[1]?.caption).toBe("Celular, 390px")
    // The signed URL serves the file.
    const url = task.delivery?.images[0]?.url ?? ""
    expect(url).toStartWith("https://")
    expect((await fetch(url)).status).toBe(200)

    // The next agent reads it in get_task.
    const seen = await tool(other.key, "get_task", { task: code })
    expect(seen.text).toContain("## Latest delivery (round 1")
    expect(seen.text).toContain("Not verified:")
    expect(seen.text).toContain("Celular, 390px")
  })

  test("an unknown or reused image id fails and leaves the task with the agent", async () => {
    const code = await newTask(alpha, "Id ruim")
    await working(agent.key, code)
    const id = await upload(agent.key, code)

    const unknown = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Pronto",
      images: [{ id: "nao-e-um-id.png", caption: "x" }],
    })
    expect(unknown.isError).toBe(true)
    expect(unknown.text).toContain("upload_delivery_image")

    const twice = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Pronto",
      images: [
        { id, caption: "a" },
        { id, caption: "b" },
      ],
    })
    expect(twice.isError).toBe(true)

    const missing = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Pronto",
      images: [{ id: `${crypto.randomUUID()}.png`, caption: "nunca enviada" }],
    })
    expect(missing.isError).toBe(true)
    expect(missing.text).toContain("was not uploaded")

    // Nothing was submitted: the agent still holds it, and the good id still works.
    expect((await detail(code)).status).toBe("doing")
    const ok = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Agora sim",
      images: [{ id, caption: "Certo" }],
    })
    expect(ok.isError).toBe(false)
    expect((await detail(code)).delivery?.images).toHaveLength(1)
  })

  test("the upload tool refuses a type or size the screenshots do not allow", async () => {
    const code = await newTask(alpha, "Upload ruim")
    const gif = await tool(agent.key, "upload_delivery_image", {
      task: code,
      contentType: "image/gif",
      size: 100,
    })
    expect(gif.isError).toBe(true)
    const big = await tool(agent.key, "upload_delivery_image", {
      task: code,
      contentType: "image/png",
      size: 11 * 1024 * 1024,
    })
    expect(big.isError).toBe(true)
  })
})

describe("a delivery without screenshots", () => {
  test("an old call with only a summary still works, and reminds about screenshots", async () => {
    const code = await newTask(alpha, "Só resumo")
    await working(agent.key, code)
    const submitted = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Corrigi o fuso.",
    })
    expect(submitted.isError).toBe(false)
    expect(submitted.text).toContain("Reminder")
    expect(submitted.text).toContain("attach_delivery_images")

    const task = await detail(code)
    expect(task.delivery).toMatchObject({
      round: 1,
      summary: "Corrigi o fuso.",
      verified: [],
      notVerified: [],
      notes: null,
      images: [],
    })
  })

  test("screenshots can be attached afterwards by the same agent only, while in review", async () => {
    const code = await newTask(alpha, "Anexar depois")
    await working(agent.key, code)
    await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Sem prints ainda.",
    })

    const id = await upload(agent.key, code)
    // Another agent cannot add to a delivery that is not theirs.
    const stranger = await tool(other.key, "attach_delivery_images", {
      task: code,
      images: [{ id, caption: "Alheio" }],
    })
    expect(stranger.isError).toBe(true)

    const attached = await tool(agent.key, "attach_delivery_images", {
      task: code,
      images: [{ id, caption: "Tema escuro" }],
    })
    expect(attached.isError).toBe(false)
    expect((await detail(code)).delivery?.images).toMatchObject([
      { caption: "Tema escuro" },
    ])

    // Once a person approves it, the delivery is closed.
    await ws.call("POST", `/workspaces/tasks/${code}/approve`)
    const late = await tool(agent.key, "attach_delivery_images", {
      task: code,
      images: [{ id: await upload(agent.key, code), caption: "Tarde" }],
    })
    expect(late.isError).toBe(true)
    expect(late.text).toContain("Para revisar")
  })

  test("a delivery holds six screenshots at most", async () => {
    const code = await newTask(alpha, "Limite")
    await working(agent.key, code)
    await tool(agent.key, "submit_for_review", { task: code, summary: "Ok" })
    const images: { id: string; caption: string }[] = []
    for (let index = 0; index < 7; index += 1) {
      images.push({
        id: await upload(agent.key, code),
        caption: `Print ${index}`,
      })
    }
    // Seven in one call is refused by the schema; six fit, the next one does not.
    expect(
      (await tool(agent.key, "attach_delivery_images", { task: code, images }))
        .isError
    ).toBe(true)
    expect(
      (
        await tool(agent.key, "attach_delivery_images", {
          task: code,
          images: images.slice(0, 6),
        })
      ).isError
    ).toBe(false)
    const extra = await tool(agent.key, "attach_delivery_images", {
      task: code,
      images: [{ id: images[6]?.id ?? "", caption: "Sétimo" }],
    })
    expect(extra.isError).toBe(true)
    expect(extra.text).toContain("up to 6")
  })
})

describe("upload ids", () => {
  test("two concurrent calls with the same id attach it once and keep the file", async () => {
    const code = await newTask(alpha, "Corrida")
    await working(agent.key, code)
    await tool(agent.key, "submit_for_review", { task: code, summary: "Ok" })
    const id = await upload(agent.key, code)

    const calls = await Promise.all(
      [0, 1, 2].map((index) =>
        tool(agent.key, "attach_delivery_images", {
          task: code,
          images: [{ id, caption: `Chamada ${index}` }],
        })
      )
    )
    const won = calls.filter((call) => !call.isError)
    const lost = calls.filter((call) => call.isError)
    expect(won).toHaveLength(1)
    expect(lost).toHaveLength(2)
    for (const call of lost) {
      expect(call.text).toContain("already attached")
    }

    const images = (await detail(code)).delivery?.images ?? []
    expect(images).toHaveLength(1)
    // The loser's cleanup did not delete the attached object.
    expect((await fetch(images[0]?.url ?? "")).status).toBe(200)
  })

  test("a call overtaken by another with the same id is told so", async () => {
    const code = await newTask(alpha, "Ultrapassada")
    await working(agent.key, code)
    await tool(agent.key, "submit_for_review", { task: code, summary: "Ok" })
    const id = await upload(agent.key, code)
    const attach = () =>
      tool(agent.key, "attach_delivery_images", {
        task: code,
        images: [{ id, caption: "A mesma" }],
      })
    storage.after = {
      name: "complete",
      run: async () => expect((await attach()).isError).toBe(false),
    }
    const overtaken = await attach()
    expect(overtaken.isError).toBe(true)
    expect(overtaken.text).toContain("already attached")
    expect((await detail(code)).delivery?.images).toHaveLength(1)
  })

  test("an id already attached is refused, and the attached image stays", async () => {
    const code = await newTask(alpha, "Reenvio")
    await working(agent.key, code)
    await tool(agent.key, "submit_for_review", { task: code, summary: "Ok" })
    const id = await upload(agent.key, code)
    expect(
      (
        await tool(agent.key, "attach_delivery_images", {
          task: code,
          images: [{ id, caption: "Primeira" }],
        })
      ).isError
    ).toBe(false)

    const again = await tool(agent.key, "attach_delivery_images", {
      task: code,
      images: [{ id, caption: "De novo" }],
    })
    expect(again.isError).toBe(true)
    expect(again.text).toContain("already attached")
    expect(again.text).toContain("upload_delivery_image")

    const images = (await detail(code)).delivery?.images ?? []
    expect(images).toHaveLength(1)
    expect((await fetch(images[0]?.url ?? "")).status).toBe(200)
  })

  test("an id works only for the key and the task it was issued to", async () => {
    const code = await newTask(alpha, "Dono do id")
    const elsewhere = await newTask(alpha, "Outra tarefa")
    await working(agent.key, code)
    await working(agent.key, elsewhere)
    await tool(agent.key, "submit_for_review", { task: code, summary: "Ok" })
    const id = await upload(agent.key, code)

    // Another task of the same agent.
    await tool(agent.key, "submit_for_review", {
      task: elsewhere,
      summary: "Ok",
    })
    const wrongTask = await tool(agent.key, "attach_delivery_images", {
      task: elsewhere,
      images: [{ id, caption: "Troca" }],
    })
    expect(wrongTask.isError).toBe(true)
    expect(wrongTask.text).toContain("was not issued to you for this task")

    // Another agent key on the same task.
    const wrongKey = await tool(other.key, "attach_delivery_images", {
      task: code,
      images: [{ id, caption: "Roubo" }],
    })
    expect(wrongKey.isError).toBe(true)

    // The owner still can.
    expect(
      (
        await tool(agent.key, "attach_delivery_images", {
          task: code,
          images: [{ id, caption: "Meu" }],
        })
      ).isError
    ).toBe(false)
  })

  test("a file sent without the headers is refused, and the agent told what to do", async () => {
    const code = await newTask(alpha, "Sem os cabeçalhos")
    await working(agent.key, code)
    const slot = await tool(agent.key, "upload_delivery_image", {
      task: code,
      contentType: "image/png",
      size: PNG.byteLength,
    })
    const id = /^id: (\S+)$/m.exec(slot.text)?.[1] ?? ""
    const url = /^url: (\S+)$/m.exec(slot.text)?.[1] ?? ""
    const put = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "image/png" },
      body: PNG,
    })
    expect(put.status).toBe(403)

    const refused = await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Pronto",
      images: [{ id, caption: "x" }],
    })
    expect(refused.isError).toBe(true)
    expect(refused.text).toContain("exactly the headers")
    expect(refused.text).toContain("upload_delivery_image")
  })

  test("a delivery from an earlier round takes no screenshots", async () => {
    const code = await newTask(alpha, "Rodada antiga")
    await working(agent.key, code)
    await tool(agent.key, "submit_for_review", { task: code, summary: "Ok" })
    // The task entered review again without a delivery of its own.
    await getDb()
      .update(tasks)
      .set({ statusChangedAt: new Date(Date.now() + 60_000) })
      .where(eq(tasks.id, (await detail(code)).id))
    const late = await tool(agent.key, "attach_delivery_images", {
      task: code,
      images: [{ id: await upload(agent.key, code), caption: "Rodada nova" }],
    })
    expect(late.isError).toBe(true)
    expect(late.text).toContain("earlier round")
    expect((await detail(code)).delivery?.images).toHaveLength(0)
  })
})

describe("rounds", () => {
  test("a task sent back and submitted again keeps the first round with its return comment", async () => {
    const code = await newTask(alpha, "Devolvida")
    await working(agent.key, code)
    await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Primeira versão",
    })
    expect(
      (
        await ws.call("POST", `/workspaces/tasks/${code}/return`, {
          comment: "Falta o tema escuro.",
        })
      ).status
    ).toBe(200)

    await working(agent.key, code)
    const id = await upload(agent.key, code)
    await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Segunda versão",
      images: [{ id, caption: "Tema escuro" }],
    })

    const task = await detail(code)
    expect(task.delivery).toMatchObject({
      round: 2,
      summary: "Segunda versão",
    })
    expect(task.earlierDeliveries).toHaveLength(1)
    expect(task.earlierDeliveries[0]).toMatchObject({
      round: 1,
      agentName: "Claude no Mac",
      returnComment: "Falta o tema escuro.",
    })
    expect(task.earlierDeliveries[0]?.returnedAt).toBeString()
  })
})

describe("who sees a delivery", () => {
  test("a member limited to other projects does not see it, one who sees the project does", async () => {
    const hidden = await newTask(beta, "Escondida")
    await working(agent.key, hidden)
    await tool(agent.key, "submit_for_review", {
      task: hidden,
      summary: "Segredo da Beta",
    })
    const visible = await newTask(alpha, "Visível")
    await working(agent.key, visible)
    await tool(agent.key, "submit_for_review", {
      task: visible,
      summary: "Aberto da Alpha",
    })

    // The limited member sees Alpha's delivery...
    expect((await detail(visible, limited)).delivery?.summary).toBe(
      "Aberto da Alpha"
    )
    // ...and the whole task of Beta is a 404, delivery included.
    const res = await limited.call("GET", `/workspaces/tasks/${hidden}`)
    expect(res.status).toBe(404)
    expect(JSON.stringify(await res.json())).not.toContain("Segredo")
    // The owner sees both.
    expect((await detail(hidden)).delivery?.summary).toBe("Segredo da Beta")
  })

  test("deleting a task removes its deliveries", async () => {
    const code = await newTask(alpha, "Apagar")
    await working(agent.key, code)
    const id = await upload(agent.key, code)
    await tool(agent.key, "submit_for_review", {
      task: code,
      summary: "Some junto",
      images: [{ id, caption: "Print" }],
    })
    expect((await ws.call("DELETE", `/workspaces/tasks/${code}`)).status).toBe(
      200
    )
    expect((await ws.call("GET", `/workspaces/tasks/${code}`)).status).toBe(404)
  })
})
