import { hc } from "hono/client"
// Type-only: the server's code never reaches the browser bundle.
import type { AppType } from "api/client"

import { isRecord } from "@/lib/is-record"

const NETWORK_ERROR = "Não foi possível conectar. Tente novamente."
const RATE_LIMIT_MESSAGE =
  "Muitas tentativas. Aguarde um instante e tente de novo."
const FORBIDDEN_MESSAGE = "Você não tem permissão para fazer isso."

/** Typed RPC client for the API's routes. */
export const api = hc<AppType>("/")

/** Every failed call ends up as this. */
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  /** Seconds to wait before retrying; sent with `COOLDOWN`. */
  readonly retryAfter: number | undefined

  constructor(
    code: string,
    message: string,
    status: number,
    retryAfter?: number
  ) {
    super(message)
    this.name = "ApiError"
    this.code = code
    this.status = status
    this.retryAfter = retryAfter
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/**
 * The JSON of a typed Hono response. Routes declare their success body only;
 * failures reach us through the server's error handler, untyped, so the
 * status is not narrowed to 2xx. A variant typed as a failure is left out.
 */
type SuccessData<R> = R extends { ok: false }
  ? never
  : R extends { json(): Promise<infer T> }
    ? T
    : never

async function readBody(response: Response): Promise<unknown> {
  const type = response.headers.get("content-type") ?? ""
  if (!type.includes("json")) return undefined

  try {
    return await response.json()
  } catch {
    return undefined
  }
}

/**
 * Awaits a Hono RPC call and returns its JSON, or throws an `ApiError`.
 * A dropped connection becomes `NETWORK` (status 0), so callers handle one
 * error shape. Routes that answer with an empty body resolve to `undefined`.
 */
export async function unwrap<R extends Response>(
  request: Promise<R>
): Promise<SuccessData<R>> {
  let response: R

  try {
    response = await request
  } catch {
    throw new ApiError("NETWORK", NETWORK_ERROR, 0)
  }

  const body = await readBody(response)

  if (!response.ok) {
    const code =
      isRecord(body) && typeof body.code === "string" ? body.code : ""
    const message =
      isRecord(body) && typeof body.message === "string" ? body.message : ""
    const retryAfter =
      isRecord(body) && typeof body.retryAfter === "number"
        ? body.retryAfter
        : undefined

    throw new ApiError(
      code || `HTTP_${response.status}`,
      message,
      response.status,
      retryAfter
    )
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the shape is the route's declared output, checked by the server's types
  return body as SuccessData<R>
}

/** The API's own error codes, in pt-BR. */
const API_MESSAGES: Record<string, string> = {
  FORBIDDEN: FORBIDDEN_MESSAGE,
  NOT_FOUND: "Não encontramos o que você procura. Atualize a página.",
  PAYLOAD_TOO_LARGE: "Este envio é grande demais.",
  NETWORK: NETWORK_ERROR,
  TIMEOUT: "O servidor demorou demais para responder. Tente de novo.",
}

function lookup(table: Record<string, string>, code: string) {
  return Object.hasOwn(table, code) ? table[code] : undefined
}

/**
 * pt-BR copy for any error from a hook. The code decides; the server's own
 * `message` is never shown (it is not localized). Unknown codes use the
 * caller's `fallback`, which should say what failed and what to do next.
 */
export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!isApiError(error)) return fallback

  const known = lookup(API_MESSAGES, error.code)
  if (known) return known

  if (error.status === 429) {
    return RATE_LIMIT_MESSAGE
  }
  if (error.status === 401) {
    return "Sua sessão expirou. Entre novamente."
  }
  if (error.status === 403) return FORBIDDEN_MESSAGE

  return fallback
}
