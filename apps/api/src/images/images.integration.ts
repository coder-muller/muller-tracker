/**
 * Photos, logos and task screenshots from the upload to the deletion, over the
 * real routes, Postgres and SDK, with the storages in memory. Run from
 * apps/api:
 *   bun --env-file=../../.env test ./src/images/images.integration.ts
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test"
import { eq } from "drizzle-orm"

import { startStorage, storage } from "./storage.fake"
import { app } from "../app"
import { copyOldImages } from "../copy-images"
import { getDb } from "../db"
import { storedFiles, taskImages, users, workspaces } from "../db/schema"
import {
  createFixtures,
  stringAt,
  type Actor,
  type Fixtures,
} from "../realtime/integration-support"
import { deleteOwnedImages } from "./cleanup"
import { sweepImages } from "./sweep"

const PHOTO = "/api/account/photo"
const DAY_MS = 24 * 60 * 60 * 1000

let fx: Fixtures
let stopStorage: () => Promise<void>

beforeAll(async () => {
  stopStorage = await startStorage()
  fx = await createFixtures()
})
afterAll(() => stopStorage())
beforeEach(async () => {
  storage.reset()
  await getDb().delete(storedFiles)
  await getDb().update(users).set({ image: null })
})

/** A WebP no other call makes. */
const webp = () =>
  new Uint8Array([
    ...new TextEncoder().encode("RIFF1234WEBPVP8 "),
    ...crypto.getRandomValues(new Uint8Array(24)),
  ])

async function call(
  actor: Actor,
  method: string,
  path: string,
  body?: unknown
) {
  const response = await app.request(path, {
    method,
    headers: {
      cookie: actor.cookie,
      "content-type": "application/json",
      "x-workspace-id": fx.w1,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const bytes = await response.bytes()
  const isJson = response.headers.get("content-type")?.includes("json")
  const json: unknown = isJson
    ? JSON.parse(new TextDecoder().decode(bytes))
    : null
  return { status: response.status, headers: response.headers, bytes, json }
}

/** What the page does up to the bytes; answers the tmp key. */
async function send(bytes = webp(), base = PHOTO, contentType = "image/webp") {
  const ticket = await call(fx.owner, "POST", `${base}/uploads`, {
    contentType,
    size: bytes.length,
  })
  expect(ticket.status).toBe(200)
  const sent = await fetch(stringAt(ticket.json, "url"), {
    method: "PUT",
    headers: {
      "content-type": stringAt(ticket.json, "headers", "content-type"),
      "if-none-match": stringAt(ticket.json, "headers", "if-none-match"),
    },
    body: bytes,
  })
  expect(sent.status).toBe(200)
  return stringAt(ticket.json, "key")
}

const save = (key: string) => call(fx.owner, "PUT", PHOTO, { key })

async function savePhoto(bytes = webp()) {
  const saved = await save(await send(bytes))
  expect(saved.status).toBe(200)
  return stringAt(saved.json, "image")
}

const open = (image: string, actor = fx.owner) => call(actor, "GET", image)
const keys = async () =>
  (await getDb().select().from(storedFiles)).map(({ key }) => key).toSorted()
const keyOf = (image: string) => image.replace("/api/images/", "")
const photoNow = async () =>
  (await getDb().select().from(users).where(eq(users.id, fx.owner.userId)))[0]
    ?.image

/** Everything stored was given its key long ago. */
const age = () =>
  getDb()
    .update(storedFiles)
    .set({ createdAt: new Date(Date.now() - DAY_MS) })

/** A photo from before Müller Upload. */
async function oldPhoto(bytes = webp()) {
  const image = `/api/images/users/${fx.owner.userId}/avatar/${crypto.randomUUID()}.webp`
  storage.old.set(keyOf(image), bytes)
  await getDb()
    .update(users)
    .set({ image })
    .where(eq(users.id, fx.owner.userId))
  return image
}

describe("a new image", () => {
  test("is kept, shown to who may see it and cached by the browser", async () => {
    const bytes = webp()
    const image = await savePhoto(bytes)
    expect([...storage.files.values()].map((f) => f.isTemporary)).toEqual([
      false,
    ])
    const shown = await open(image, fx.member)
    expect(shown.bytes).toEqual(bytes)
    expect(shown.headers.get("content-type")).toBe("image/webp")
    expect(shown.headers.get("cache-control")).toContain("max-age=604800")
    expect((await open(image, fx.other)).status).toBe(403)
    expect(storage.old.size).toBe(0)
  })

  test("saved again after a lost answer is the same image", async () => {
    const key = await send()
    const [first, second] = [await save(key), await save(key)]
    expect(second.status).toBe(200)
    expect(stringAt(second.json, "image")).toBe(stringAt(first.json, "image"))
    expect(await keys()).toEqual([key.replace("tmp/", "")])
  })

  test("that is not an image, or never arrived, is not saved", async () => {
    const fake = await save(await send(new TextEncoder().encode("<svg></svg>")))
    expect(fake.json).toMatchObject({ code: "IMAGE_INVALID" })
    const ticket = await call(fx.owner, "POST", `${PHOTO}/uploads`, {
      contentType: "image/webp",
      size: 9,
    })
    const unsent = await save(stringAt(ticket.json, "key"))
    expect(unsent.json).toMatchObject({ code: "IMAGE_NOT_FOUND" })
    expect(await photoNow()).toBeNull()
    expect([...storage.files.values()].every((f) => f.isTemporary)).toBe(true)
  })

  test("the service could not keep is not saved, and can be tried again", async () => {
    const key = await send()
    storage.broken.set("keep", "UPLOADS_BLOCKED")
    expect((await save(key)).status).toBe(502)
    expect(await photoNow()).toBeNull()
    storage.broken.clear()
    expect((await save(key)).status).toBe(200)
  })

  test("a page from before the change is told to refresh, before it sends", async () => {
    const answer = await call(fx.owner, "POST", `${PHOTO}/upload-url`, {
      contentType: "image/webp",
      size: 10,
    })
    expect(answer.json).toMatchObject({ code: "NOT_FOUND" })
    expect(storage.files.size).toBe(0)
  })
})

describe("a replaced image", () => {
  test("can be put back for a day, and then is deleted", async () => {
    const [firstBytes, secondBytes] = [webp(), webp()]
    const first = await savePhoto(firstBytes)
    // The day starts when it is replaced, however old it is.
    await age()
    const second = await save(await send(secondBytes))
    expect((await open(first)).status).toBe(404)

    await sweepImages()
    const undone = await save(stringAt(second.json, "previousKey"))
    expect(stringAt(undone.json, "image")).toBe(first)
    expect((await open(first)).bytes).toEqual(firstBytes)

    await age()
    await sweepImages()
    expect([...storage.files.values()].map((f) => f.bytes)).toEqual([
      firstBytes,
    ])
    expect(await keys()).toEqual([keyOf(first)])
    const late = await save(stringAt(undone.json, "previousKey"))
    expect(late.json).toMatchObject({ code: "IMAGE_NOT_FOUND" })
    expect(await photoNow()).toBe(first)
  })

  test("the service did not delete waits for the next sweep", async () => {
    await savePhoto()
    await call(fx.owner, "DELETE", PHOTO)
    await age()
    const log = spyOn(console, "error").mockImplementation(() => {})
    storage.broken.set("delete", "RATE_LIMITED")
    await sweepImages()
    log.mockRestore()
    expect(storage.files.size).toBe(1)
    storage.broken.clear()
    await sweepImages()
    expect(storage.files.size).toBe(0)
    expect(await keys()).toEqual([])
  })
})

describe("the logo of a workspace", () => {
  test("is saved, and goes with the workspace while the photo stays", async () => {
    const photo = await savePhoto()
    const base = "/api/workspaces/logo"
    const saved = await call(fx.owner, "PUT", base, {
      source: "upload",
      key: await send(webp(), base),
    })
    const logo = stringAt(saved.json, "logo")
    storage.old.set(keyOf(logo), webp())
    await getDb()
      .update(workspaces)
      .set({ logo: null })
      .where(eq(workspaces.id, fx.w1))

    await deleteOwnedImages({ workspaceIds: [fx.w1] })
    await sweepImages()
    expect(storage.old.size).toBe(0)
    expect(storage.files.size).toBe(1)
    expect(await keys()).toEqual([keyOf(photo)])
  })
})

describe("an image still in the old bucket", () => {
  test("is shown from there; replaced, it leaves and can be put back", async () => {
    const bytes = webp()
    const image = await oldPhoto(bytes)
    expect((await open(image)).bytes).toEqual(bytes)

    const replaced = await save(await send())
    expect(storage.old.size).toBe(0)
    await save(stringAt(replaced.json, "previousKey"))
    expect((await open(image)).bytes).toEqual(bytes)
  })

  test("sent by the old version and saved by this one goes to the service", async () => {
    const bytes = webp()
    const key = `tmp/users/${fx.owner.userId}/avatar/${crypto.randomUUID()}.webp`
    storage.old.set(key, bytes)
    const saved = await save(key)
    // Its tmp copy is still in the old bucket: a second save must not mind.
    expect((await save(key)).status).toBe(200)
    storage.old.clear()
    expect((await open(stringAt(saved.json, "image"))).bytes).toEqual(bytes)
    expect(await keys()).toEqual([key.replace("tmp/", "")])
  })
})

describe("the prints of a task", () => {
  const PNG = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    ),
    (char) => char.charCodeAt(0)
  )
  const TASKS = "/api/workspaces/tasks"

  async function newTask() {
    const key = Array.from({ length: 5 }, () =>
      String.fromCharCode(65 + Math.floor(Math.random() * 26))
    ).join("")
    const project = await call(fx.owner, "POST", "/api/workspaces/projects", {
      name: key,
      key,
    })
    const task = await call(fx.owner, "POST", TASKS, {
      projectId: stringAt(project.json, "project", "id"),
      title: "Com print",
    })
    return stringAt(task.json, "task", "id")
  }
  const printsOf = async (taskId: string) => {
    const { json } = await call(fx.owner, "GET", `${TASKS}/${taskId}`)
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the route's own shape
    return (json as { task: { images: { id: string; url: string }[] } }).task
      .images
  }

  test("are attached once, open by a link that repeats, and go with their row", async () => {
    const taskId = await newTask()
    const base = `${TASKS}/${taskId}/images`
    const key = await send(PNG, base, "image/png")
    const attach = () => call(fx.owner, "PUT", base, { key })
    const first = await attach()
    const second = await attach()
    expect(second.status).toBe(201)
    expect(second.json).toEqual(first.json)

    const [print, ...others] = await printsOf(taskId)
    expect(others).toEqual([])
    expect(await (await fetch(print?.url ?? "")).bytes()).toEqual(PNG)
    storage.broken.set("links", "DOWN")
    expect((await printsOf(taskId))[0]?.url).toBe(print?.url)
    storage.broken.clear()

    const elsewhere = await call(
      fx.owner,
      "PUT",
      `${TASKS}/${await newTask()}/images`,
      { key }
    )
    expect(elsewhere.status).toBe(404)

    await call(fx.owner, "DELETE", `${base}/${print?.id}`)
    await sweepImages()
    expect(storage.files.size).toBe(0)
  })

  test("from the old bucket are copied, and deleted from both with the task", async () => {
    const taskId = await newTask()
    const key = `workspaces/${fx.w1}/task/${crypto.randomUUID()}.png`
    storage.old.set(key, PNG)
    await getDb().insert(taskImages).values({
      id: crypto.randomUUID(),
      organizationId: fx.w1,
      taskId,
      key,
      width: 1,
      height: 1,
      bytes: PNG.length,
      position: 0,
    })
    expect(await copyOldImages()).toMatchObject({ copied: 1 })
    await age()
    await sweepImages()
    const [print] = await printsOf(taskId)
    expect(await (await fetch(print?.url ?? "")).bytes()).toEqual(PNG)

    expect((await call(fx.owner, "DELETE", `${TASKS}/${taskId}`)).status).toBe(
      200
    )
    await sweepImages()
    expect(storage.old.size).toBe(0)
    expect(storage.files.size).toBe(0)
  })
})

describe("the copy of the old images", () => {
  test("copies once, keeps what it copies and leaves the old bucket", async () => {
    const bytes = webp()
    const image = await oldPhoto(bytes)
    expect(await copyOldImages()).toMatchObject({ copied: 1, stopped: false })
    expect(await copyOldImages()).toMatchObject({ copied: 0, stored: 1 })
    expect(storage.old.size).toBe(1)
    storage.old.clear()
    await age()
    await sweepImages()
    expect((await open(image)).bytes).toEqual(bytes)
    expect([...storage.files.values()].map((f) => f.isTemporary)).toEqual([
      false,
    ])
  })

  test("does not bring back an image removed while it was being copied", async () => {
    const image = await oldPhoto()
    storage.after = {
      name: "keep",
      run: () => call(fx.owner, "DELETE", PHOTO),
    }
    expect(await copyOldImages()).toMatchObject({ copied: 0, gone: 1 })
    expect(await keys()).not.toContain(keyOf(image))
    await age()
    await sweepImages()
    expect(storage.files.size).toBe(0)
  })

  test("goes on past an image that is nowhere, and stops at what fails for all", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {})
    const warn = spyOn(console, "warn").mockImplementation(() => {})
    await oldPhoto()
    storage.old.clear()
    expect(await copyOldImages()).toMatchObject({ missing: 1, stopped: false })

    await oldPhoto()
    storage.broken.set("begin", "STORAGE_LIMIT")
    expect(await copyOldImages()).toMatchObject({ copied: 0, stopped: true })
    storage.broken.clear()
    storage.visibility = "public"
    expect(await copyOldImages()).toMatchObject({ copied: 0, stopped: true })
    const said = log.mock.calls.flat().join("\n")
    expect(said).toContain("falta espaço")
    expect(said).toContain("é público")
    log.mockRestore()
    warn.mockRestore()
  })
})
