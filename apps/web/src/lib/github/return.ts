/** What GitHub's browser callbacks put in `?github=` of the page they send you back to. */
export type GithubReturn = {
  kind: "success" | "error"
  message: string
}

const SUCCESS: Record<string, string> = {
  configured: "GitHub App criado",
  connected: "GitHub conectado",
  installed: "GitHub instalado neste workspace",
  updated: "Repositórios atualizados",
}

const ERROR: Record<string, string> = {
  oauth_denied: "Você não autorizou o acesso. Conecte de novo quando quiser.",
  oauth_failed: "O GitHub não confirmou a conexão. Tente de novo.",
  state_expired: "O pedido expirou. Comece de novo.",
  state_invalid: "Não reconhecemos esse pedido. Comece de novo.",
  manifest_failed: "O GitHub não criou o app. Tente de novo.",
  app_already_configured: "O app do GitHub já foi criado.",
  installation_not_visible:
    "Sua conta não enxerga essa instalação. Peça acesso ao dono da organização.",
  installation_already_linked:
    "Essa instalação já está vinculada a outro workspace.",
  not_connected: "Conecte sua conta do GitHub primeiro.",
  github_unavailable:
    "Não foi possível falar com o GitHub agora. Tente de novo em instantes.",
  not_found: "Não encontramos o que você procura no GitHub.",
  invalid_input: "O GitHub devolveu algo que não entendemos. Tente de novo.",
}

/** What to tell the person, or null when the query string is not a GitHub return. */
export function githubReturnOf(search: string): GithubReturn | null {
  const params = new URLSearchParams(search)
  const result = params.get("github")
  if (!result) return null
  if (result === "error") {
    const reason = params.get("reason") ?? ""
    return {
      kind: "error",
      message: ERROR[reason] ?? "Não foi possível concluir com o GitHub.",
    }
  }
  const message = SUCCESS[result]
  return message ? { kind: "success", message } : null
}

/** The same address without the GitHub return, ready for `history.replace`. */
export function withoutGithubReturn(href: string): string {
  const url = new URL(href, "http://x")
  url.searchParams.delete("github")
  url.searchParams.delete("reason")
  return `${url.pathname}${url.search}${url.hash}`
}

/** `returnTo` for the API: a path of this app, within what it accepts, else just the path. */
export function returnToOf(location: {
  pathname: string
  search: string
  hash: string
}): string {
  const full = `${location.pathname}${location.search}${location.hash}`
  const accepted = /^\/(?![/\\])[A-Za-z0-9\-._~!$&'()*+,;=:@%/?#]*$/
  if (full.length <= 200 && accepted.test(full)) return full
  return accepted.test(location.pathname) ? location.pathname : "/"
}
