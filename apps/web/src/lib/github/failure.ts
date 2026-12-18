/** What to do about a refused merge, by the API's `code`. */
export type MergeFailure = {
  message: string
  /** Read GitHub again: what is on screen is out of date. */
  refresh: boolean
  /** Ask the person to connect GitHub again. */
  reconnect: boolean
  /** Offer "Abrir PR": the fix is on GitHub. */
  openPr: boolean
}

/**
 * The words for a refused merge. GitHub's own sentence (the API forwards it
 * as `message`) is shown as is when it is the reason; the rest is ours.
 */
export function mergeFailure(code: string, message: string): MergeFailure {
  const base = { refresh: false, reconnect: false, openPr: true }
  switch (code) {
    case "GITHUB_REFUSED":
    case "NOT_MERGEABLE":
      return {
        ...base,
        message: message
          ? `O GitHub recusou o merge: ${message}`
          : "O GitHub recusou o merge.",
        refresh: true,
      }
    case "HEAD_MOVED":
      return {
        ...base,
        message:
          "O PR recebeu commits novos enquanto você revisava. Veja o que mudou e revise de novo.",
        refresh: true,
      }
    case "BLOCKED":
      return {
        ...base,
        message: "O PR ainda não está pronto para merge.",
        refresh: true,
      }
    case "METHOD_NOT_ALLOWED":
      return {
        ...base,
        message: "O repositório não permite esse método de merge.",
        refresh: true,
      }
    case "NOT_CONNECTED":
    case "TOKEN_EXPIRED":
      return {
        ...base,
        message: "Sua conexão com o GitHub expirou. Conecte de novo.",
        reconnect: true,
        openPr: false,
      }
    case "NO_PR":
    case "NOT_INSTALLED":
    case "APP_NOT_CONFIGURED":
      return {
        ...base,
        message:
          "O GitHub não está ligado a este PR. Faça o merge pelo GitHub e conclua a tarefa.",
        refresh: true,
      }
    case "INVALID_STATUS":
      return {
        ...base,
        message: "A tarefa mudou de status. Atualize a página.",
        openPr: false,
      }
    case "FORBIDDEN":
      return {
        ...base,
        message: "Você não tem permissão para fazer merge.",
        openPr: false,
      }
    case "GITHUB_UNAVAILABLE":
      return {
        ...base,
        message: "Não foi possível falar com o GitHub agora. Tente de novo.",
      }
    default:
      return {
        ...base,
        message: message || "Não foi possível fazer o merge. Tente de novo.",
      }
  }
}
