import { randomLogoSeed, workspaceLogoUrl } from "api/workspaces-shared"

/** Shown when a workspace was created but the picture chosen for it did not go up. */
export const LOGO_NOT_SENT =
  "Workspace criado, mas o logo não foi enviado. Você pode enviar de novo em Configurações."

/** A fresh logo in the shared style: a new workspace's default, and "Sortear logo". */
export function randomWorkspaceLogo(): string {
  return workspaceLogoUrl(randomLogoSeed())
}

/** Up to two initials, for when there is no image (or it fails to load). */
export function monogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = words[0]
  if (!first) return "?"

  const initials =
    words.length === 1
      ? Array.from(first).slice(0, 2).join("")
      : `${Array.from(first)[0] ?? ""}${Array.from(words.at(-1) ?? "")[0] ?? ""}`

  return initials.toLocaleUpperCase("pt-BR")
}
