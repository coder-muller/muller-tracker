/*
 * Every page's title, description and indexing policy, in one pure module.
 * Three consumers read it: the build (vite.config.ts bakes a <head> per page
 * into dist/_pages, because link scrapers and crawlers do not run JS), the
 * router (document.title on navigation) and the tests. No DOM and no "@/"
 * imports on purpose: the Vite config loads it outside the app's aliases.
 */

export const SITE_URL = "https://tracker.muller.sh"

export const DEFAULT_DESCRIPTION = "Suas tarefas, resolvidas por agentes."

export type Page = {
  /** TanStack path; `$param` is one non-empty segment. */
  path: string
  /** The full document title. */
  title: string
  description?: string
  /** False adds noindex (meta tag and X-Robots-Tag header). */
  index: boolean
  /** Listed in sitemap.xml. */
  sitemap?: boolean
}

const titled = (name: string) => `${name} · Müller Tracker`

export const NOT_FOUND_TITLE = titled("Página não encontrada")

export const PAGES: readonly Page[] = [
  {
    path: "/",
    title: "Müller Tracker · Suas tarefas, resolvidas por agentes",
    description: DEFAULT_DESCRIPTION,
    index: true,
    sitemap: true,
  },
  {
    path: "/sign-in",
    title: titled("Entrar"),
    description:
      "Entre no Müller Tracker com e-mail e senha ou com uma passkey e retome as tarefas da sua equipe.",
    index: true,
  },
  {
    path: "/sign-up",
    title: titled("Criar conta"),
    description:
      "Crie sua conta no Müller Tracker e deixe os agentes resolverem as tarefas da sua equipe.",
    index: true,
  },
  { path: "/forgot-password", title: titled("Recuperar senha"), index: false },
  { path: "/reset-password", title: titled("Nova senha"), index: false },
  { path: "/onboarding", title: titled("Primeiros passos"), index: false },
  { path: "/inbox", title: titled("Caixa de entrada"), index: false },
  { path: "/projects", title: titled("Projetos"), index: false },
  { path: "/projects/$key", title: titled("Tarefas"), index: false },
  { path: "/projects/$key/$number", title: titled("Tarefa"), index: false },
  { path: "/admin", title: titled("Administração"), index: false },
  { path: "/invite/$id", title: titled("Convite"), index: false },
  { path: "/settings", title: titled("Configurações"), index: false },
  { path: "/settings/workspace", title: titled("Geral"), index: false },
  { path: "/settings/members", title: titled("Membros"), index: false },
  { path: "/settings/invitations", title: titled("Convites"), index: false },
  { path: "/settings/account", title: titled("Sua conta"), index: false },
  { path: "/account", title: titled("Sua conta"), index: false },
  { path: "/invitations", title: titled("Convites"), index: false },
  { path: "/settings/audit", title: titled("Auditoria"), index: false },
  { path: "/settings/projects", title: titled("Projetos"), index: false },
  { path: "/settings/agents", title: titled("Agentes"), index: false },
]

const segmentsOf = (path: string) => path.split("/").filter(Boolean)

const isParam = (segment: string) => segment.startsWith("$")

/** Static segments beat `$param` ones, position by position. */
const specificity = (page: Page) =>
  segmentsOf(page.path).map((segment) => (isParam(segment) ? 1 : 0))

const compareSpecificity = (a: Page, b: Page) => {
  const left = specificity(a)
  const right = specificity(b)
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] !== right[i]) return left[i] - right[i]
  }
  return left.length - right.length
}

/** The pages in matching order: a static path always wins over a param one. */
export const MATCH_ORDER: readonly Page[] = PAGES.toSorted(compareSpecificity)

const matches = (page: Page, segments: string[]) => {
  const expected = segmentsOf(page.path)
  return (
    expected.length === segments.length &&
    expected.every((part, i) => isParam(part) || part === segments[i])
  )
}

/** The page for a URL pathname (trailing slash tolerant), if there is one. */
export function matchPage(pathname: string): Page | undefined {
  const segments = segmentsOf(pathname)
  return MATCH_ORDER.find((page) => matches(page, segments))
}

const TASK_PATH = "/projects/$key/$number"

/**
 * The tab title for a URL pathname. A task's own page names the task by its
 * code (`TRA-9 · Müller Tracker`): the code is in the URL, so it shows at once,
 * also while the task loads or when it does not exist. Anything that is not a
 * code (`/projects/x/y`) keeps the page's generic title.
 */
export function titleFor(pathname: string): string {
  const page = matchPage(pathname)
  if (page?.path === TASK_PATH) {
    const [, key = "", number = ""] = segmentsOf(pathname)
    // The API's rules: 2–5 letters, 1–9 digits (tasks/shared.ts).
    if (/^[A-Za-z]{2,5}$/.test(key) && /^[1-9][0-9]{0,8}$/.test(number)) {
      return titled(`${key.toUpperCase()}-${number}`)
    }
  }
  return page?.title ?? NOT_FOUND_TITLE
}

/** A file-name-safe name for the page's baked HTML (dist/_pages/<slug>.html). */
export function pageSlug(path: string) {
  const slug = segmentsOf(path)
    .map((segment) => segment.replace("$", "_"))
    .join("-")
  return slug || "index"
}
