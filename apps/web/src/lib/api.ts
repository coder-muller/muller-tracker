import { hc } from "hono/client"
// Type-only: the server's code never reaches the browser bundle.
import type { AppType } from "api/client"

import { NETWORK_ERROR, RATE_LIMIT_MESSAGE } from "@/lib/auth/error-messages"
import { isRecord } from "@/lib/is-record"
import { REALTIME_ORIGIN_HEADER } from "@/lib/realtime/constants"
import { realtimeOrigin } from "@/lib/realtime/origin"
import {
  getBelievedWorkspaceId,
  notifyWorkspaceChanged,
  WORKSPACE_HEADER,
} from "@/lib/workspaces/workspace-header"

function pathOf(input: Parameters<typeof fetch>[0]): string {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url
  try {
    return new URL(url, window.location.origin).pathname
  } catch {
    return ""
  }
}

/**
 * Adds `x-workspace-id` (and this tab's realtime origin) to every
 * `/api/workspaces/*` call.
 */
const fetchWithWorkspace: typeof fetch = (input, init) => {
  const workspaceId = getBelievedWorkspaceId()
  if (!pathOf(input).startsWith("/api/workspaces/")) return fetch(input, init)

  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  )
  // A call that names its workspace (query/mutation of that workspace) keeps it.
  if (workspaceId && !headers.has(WORKSPACE_HEADER))
    headers.set(WORKSPACE_HEADER, workspaceId)
  headers.set(REALTIME_ORIGIN_HEADER, realtimeOrigin)
  return fetch(input, { ...init, headers })
}

/** Typed RPC client for the custom routes (`/api/workspaces/*`, `/api/account/*`). */
export const api = hc<AppType>("/", { fetch: fetchWithWorkspace })

export const WORKSPACE_CHANGED = "WORKSPACE_CHANGED"

/** For the few screens that can show it (a long job started in the old workspace). */
export const WORKSPACE_CHANGED_MESSAGE =
  "Você trocou de workspace em outra aba. Recarregue a página para continuar."

/** Every failed call, from our routes or from better-auth, ends up as this. */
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

    // Another tab or device switched workspaces: refresh instead of showing an error.
    if (response.status === 409 && code === WORKSPACE_CHANGED)
      notifyWorkspaceChanged()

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

type AuthResult<T> = Promise<{
  data: T | null
  error: {
    code?: string | undefined
    message?: string | undefined
    status: number
  } | null
}>

/**
 * The same for the better-auth client, which returns `{ data, error }`
 * instead of throwing: unwraps `data`, throws an `ApiError` on `error`.
 */
export async function unwrapAuth<T>(request: AuthResult<T>): Promise<T> {
  let result: Awaited<AuthResult<T>>

  try {
    result = await request
  } catch {
    throw new ApiError("NETWORK", NETWORK_ERROR, 0)
  }

  if (result.error) {
    const { code, message, status } = result.error
    throw new ApiError(code ?? `HTTP_${status}`, message ?? "", status)
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- better-auth answers data when there is no error
  return result.data as T
}

const FORBIDDEN_MESSAGE = "Você não tem permissão para fazer isso."

/** The API's own error codes, in pt-BR. */
const API_MESSAGES: Record<string, string> = {
  FORBIDDEN: FORBIDDEN_MESSAGE,
  NOT_FOUND: "Não encontramos o que você procura. Atualize a página.",
  NO_ACTIVE_WORKSPACE: "Escolha um workspace para continuar.",
  PERMISSION_NOT_GRANTABLE: "Você não pode conceder uma permissão que não tem.",
  CANNOT_EDIT_SELF: "Você não pode alterar o próprio acesso.",
  CANNOT_EDIT_OWNER:
    "O dono do workspace tem acesso total e não pode ser alterado.",
  CANNOT_CHANGE_OWNER: "O dono do workspace não pode ser alterado.",
  CANNOT_REMOVE_SELF: "Para sair, use Sair do workspace.",
  INVALID_CODE: "Código inválido ou expirado. Peça um novo código.",
  INVALID_PASSKEY: "Não foi possível confirmar com o passkey.",
  INVALID_PROOF: "Confirme com o código ou com o passkey.",
  NO_PASSKEY: "Você não tem um passkey cadastrado.",
  COOLDOWN: "Aguarde um instante para pedir um novo código.",
  NAME_MISMATCH: "O nome digitado não confere com o do workspace.",
  PLAN_INCOMPLETE: "Escolha o que fazer com cada workspace que é seu.",
  PAYLOAD_TOO_LARGE: "Este envio é grande demais.",
  IMAGE_TYPE: "Envie uma imagem JPEG, PNG ou WebP.",
  IMAGE_TOO_LARGE: "A imagem ficou maior que 1 MB. Tente outra foto.",
  IMAGE_INVALID: "Não foi possível ler esta imagem. Tente outra.",
  IMAGE_NOT_FOUND: "O envio não chegou. Tente de novo.",
  IMAGE_STORAGE_FAILED:
    "Não foi possível guardar a imagem agora. Tente de novo.",
  IMAGE_RATE_LIMITED:
    "Muitos envios seguidos. Tente de novo em alguns minutos.",
  IMAGE_UPLOAD_ONLY: "Envie a imagem pelo botão de envio.",
  LOGO_UPLOAD_ONLY: "Envie a imagem pelo botão de envio.",
  INVALID_IMAGE: "Não foi possível usar esta imagem. Tente outra.",
  INVALID_LOGO: "Não foi possível usar este logo. Tente outro.",
  CANNOT_ACT_ON_ADMIN:
    "Contas de administradores não podem ser alteradas aqui.",
  USER_NOT_FOUND: "Esta conta não existe mais. Atualize a página.",
  OWNS_SHARED_WORKSPACE:
    "Esta conta é dona de um workspace com outros membros. Suspenda a conta em vez de removê-la.",
  NETWORK: NETWORK_ERROR,
  TIMEOUT: "O servidor demorou demais para responder. Tente de novo.",
  [WORKSPACE_CHANGED]: WORKSPACE_CHANGED_MESSAGE,
}

/** Codes better-auth sends for the calls the screens make. */
const AUTH_MESSAGES: Record<string, string> = {
  INVALID_PASSWORD: "A senha atual está incorreta.",
  PASSWORD_TOO_SHORT: "A nova senha é curta demais.",
  PASSWORD_TOO_WEAK: "A senha deve ter uma letra maiúscula e um número.",
  INVALID_OTP: "Código inválido ou expirado. Peça um novo código.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este e-mail.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este e-mail.",
  INVALID_EMAIL: "Informe um e-mail válido.",
  ORGANIZATION_ALREADY_EXISTS: "Já existe um workspace com este nome.",
  ORGANIZATION_SLUG_ALREADY_TAKEN: "Já existe um workspace com este endereço.",
  YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS:
    "Você atingiu o limite de workspaces.",
  INVITATION_NOT_FOUND: "Este convite não existe mais.",
  YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION:
    "Este convite foi enviado para outro e-mail.",
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_ORGANIZATION:
    "Você não tem permissão para editar este workspace.",
  USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION:
    "Você não faz mais parte deste workspace.",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER:
    "Só você tem a propriedade do workspace. Transfira-a antes de sair.",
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

  // Handled by refreshing workspaces; there is nothing to tell the person.
  if (error.code === WORKSPACE_CHANGED) return ""

  const known =
    lookup(API_MESSAGES, error.code) ?? lookup(AUTH_MESSAGES, error.code)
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
