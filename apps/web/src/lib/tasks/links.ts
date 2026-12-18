import { normalizePrUrl } from "@/lib/tasks/format"

const SHORT_PR = /^([\w.-]+)\/([\w.-]+)#(\d+)$/
const PR_PARTS = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/

/**
 * What a person types or pastes as a PR, as the canonical link the API takes:
 * a GitHub pull request URL (scheme and "www." optional, "/files" and
 * "?diff=" dropped) or the short `owner/repo#123`. Null for anything else.
 */
export function parsePr(text: string): string | null {
  const input = text.trim()
  const short = SHORT_PR.exec(input)
  if (short) {
    const [, owner, repo, number] = short
    return `https://github.com/${owner}/${repo}/pull/${number}`
  }
  return normalizePrUrl(input)
}

/** "muller-tracker" and "14" out of a canonical PR link. */
export function prParts(
  url: string
): { owner: string; repo: string; number: string } | null {
  const match = PR_PARTS.exec(url)
  if (!match) return null
  const [, owner = "", repo = "", number = ""] = match
  return { owner, repo, number }
}

/** A title as a branch segment: ascii, lowercase, dashes, 40 characters at most. */
export function slug(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "")
}

/** `tra-5-melhorar-a-ui-de-anexar-pr`: the project key, the number, the title. */
export function branchOf(
  projectKey: string,
  number: number,
  title: string
): string {
  const tail = slug(title)
  const head = `${projectKey.toLowerCase()}-${number}`
  return tail ? `${head}-${tail}` : head
}

/** The shareable address of a task (the same one the Trilho keeps in the URL). */
export function taskUrl(
  origin: string,
  projectKey: string,
  number: number
): string {
  return `${origin}/projects/${projectKey}/${number}`
}
