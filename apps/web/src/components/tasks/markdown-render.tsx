import { useMemo } from "react"
import DOMPurify from "dompurify"
import { marked } from "marked"

import { cn } from "@workspace/ui/lib/utils"

/**
 * Markdown to HTML, then through DOMPurify: scripts, styles, forms, event
 * handlers and `javascript:` links never survive, and neither do images
 * (prints are attached to the task, not linked from its text). Raw HTML in the
 * source is escaped, not rendered. Links open in a new tab without a referrer.
 */
const FORBID_TAGS = ["style", "form", "input", "button", "img", "svg", "iframe"]

let hooked = false
function ensureHook() {
  if (hooked) return
  hooked = true
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node instanceof HTMLAnchorElement) {
      node.setAttribute("target", "_blank")
      node.setAttribute("rel", "noreferrer noopener")
    }
  })
}

marked.use({
  gfm: true,
  breaks: true,
  renderer: {
    // Raw HTML in the text is shown as text.
    html: ({ text }) =>
      text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;"),
  },
})

function toSafeHtml(source: string): string {
  ensureHook()
  const html = marked.parse(source, { async: false })
  return DOMPurify.sanitize(html, {
    FORBID_TAGS,
    FORBID_ATTR: ["style", "srcset"],
    ALLOWED_URI_REGEXP: /^(?:https?|mailto):/i,
  })
}

const PROSE = [
  "[&_a]:underline [&_a]:decoration-foreground/30 [&_a]:underline-offset-2 hover:[&_a]:decoration-foreground",
  "[&_h1]:pt-1 [&_h1]:text-[17px] [&_h1]:font-semibold [&_h2]:pt-1 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h3]:pt-1 [&_h3]:text-[15px] [&_h3]:font-semibold [&_h4]:font-semibold",
  "[&_p]:text-pretty",
  "[&_strong]:font-semibold",
  "[&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1 [&_ul]:pl-5 [&_ol]:flex [&_ol]:list-decimal [&_ol]:flex-col [&_ol]:gap-1 [&_ol]:pl-5 [&_li]:marker:text-muted-foreground",
  "[&_code]:rounded-[5px] [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]",
  "[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:bg-muted/40 [&_pre]:px-3 [&_pre]:py-2.5 [&_pre]:font-mono [&_pre]:text-[12.5px] [&_pre]:leading-relaxed [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-[1em]",
  "[&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground",
  "[&_hr]:border-border [&_table]:block [&_table]:overflow-x-auto [&_table]:text-[13px] [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_td]:border [&_td]:px-2 [&_td]:py-1",
].join(" ")

/** The rendered text, styled like the rest of the task. */
export default function MarkdownRender({
  source,
  className,
}: {
  source: string
  className?: string
}) {
  const html = useMemo(() => toSafeHtml(source), [source])
  return (
    <div
      className={cn("flex flex-col gap-3 break-words", PROSE, className)}
      // Sanitized above: DOMPurify with scripts, handlers and images removed.
      // oxlint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
