import { getEnv } from "../env"

/** GitHub could not be reached, or answered something no route can use. */
export class GithubUnavailableError extends Error {
  constructor(message = "GitHub is unavailable") {
    super(message)
    this.name = "GithubUnavailableError"
  }
}

type Fetch = (input: Request) => Promise<Response>

let transport: Fetch = (request) => fetch(request)

/** Tests replace the network with a fake GitHub; `null` puts the real one back. */
export function setGithubTransport(next: Fetch | null) {
  transport = next ?? ((request) => fetch(request))
}

function githubApiUrl() {
  return (getEnv().GITHUB_API_URL ?? "https://api.github.com").replace(
    /\/+$/,
    ""
  )
}

export function githubWebUrl() {
  return (getEnv().GITHUB_WEB_URL ?? "https://github.com").replace(/\/+$/, "")
}

const TIMEOUT_MS = 10_000

export type GithubResponse = {
  status: number
  ok: boolean
  /** The JSON body, or null when there is none or it is not JSON. */
  json: unknown
  /** A 403/429 that is GitHub throttling us (rate-limit headers), not a refusal. */
  rateLimited: boolean
}

type CallOptions = {
  method?: string
  /** `Bearer` for tokens and the app JWT. */
  token?: string
  /** `web` is github.com (OAuth), `api` is api.github.com. */
  host?: "api" | "web"
  body?: unknown
  basic?: { user: string; password: string }
}

export async function githubCall(
  path: string,
  options: CallOptions = {}
): Promise<GithubResponse> {
  const base = options.host === "web" ? githubWebUrl() : githubApiUrl()
  const headers = new Headers({
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "muller-tracker",
  })
  if (options.token) headers.set("authorization", `Bearer ${options.token}`)
  if (options.basic) {
    headers.set(
      "authorization",
      `Basic ${Buffer.from(`${options.basic.user}:${options.basic.password}`).toString("base64")}`
    )
  }
  if (options.body !== undefined)
    headers.set("content-type", "application/json")
  const request = new Request(`${base}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? null : JSON.stringify(options.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  let response: Response
  try {
    response = await transport(request)
  } catch {
    throw new GithubUnavailableError()
  }
  const text = await response.text().catch(() => "")
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  const throttled =
    (response.status === 403 || response.status === 429) &&
    (response.headers.get("x-ratelimit-remaining") === "0" ||
      response.headers.has("retry-after"))
  return {
    status: response.status,
    ok: response.ok,
    json,
    rateLimited: response.status === 429 || throttled,
  }
}

/** A field of an untrusted JSON object, as a plain value (undefined when absent). */
export function field(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object") return undefined
  return Reflect.get(value, key)
}

export function str(value: unknown, key: string): string | undefined {
  const found = field(value, key)
  return typeof found === "string" ? found : undefined
}

export function num(value: unknown, key: string): number | undefined {
  const found = field(value, key)
  return typeof found === "number" ? found : undefined
}

export function bool(value: unknown, key: string): boolean | undefined {
  const found = field(value, key)
  return typeof found === "boolean" ? found : undefined
}

export function list(value: unknown, key: string): unknown[] {
  const found = field(value, key)
  return Array.isArray(found) ? found : []
}

/** GitHub's own explanation of a refusal, for people (never a token). */
export function messageOf(response: GithubResponse): string {
  return str(response.json, "message") ?? `GitHub answered ${response.status}`
}
