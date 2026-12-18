/** The modifier and special-key symbols that are one key cap each. */
const SYMBOL_KEYS = new Set(["⌘", "⇧", "⌥", "⌃", "↵", "⌫", "⎋", "⇥", "␣"])

export function isSymbolKey(key: string): boolean {
  return SYMBOL_KEYS.has(key)
}

/**
 * The key caps of a shortcut: `⌘⇧↵` is three, `⌘1–9` is two (`⌘` and the
 * range), `esc` is one. The leading symbols are one cap each; whatever
 * follows is the last cap. Alternatives written `J / K` come back as two
 * groups, so the caller can draw a separator between them.
 */
export function parseKeys(text: string): string[][] {
  return text
    .split(/\s+\/\s+/)
    .map((group) => group.trim())
    .filter((group) => group !== "")
    .map((group) => {
      const caps: string[] = []
      let rest = group
      while (rest !== "") {
        const first = [...rest][0]
        if (first === undefined || !SYMBOL_KEYS.has(first)) break
        caps.push(first)
        rest = rest.slice(first.length)
      }
      if (rest !== "") caps.push(rest)
      return caps
    })
}
