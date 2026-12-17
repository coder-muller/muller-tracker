/**
 * Shared pieces of the transactional emails: one neutral look (white page,
 * hairlines, no accent color) so every message reads as the same product.
 */
export const APP_NAME = "Müller Tracker"

export const INK = "#000000"
export const MUTED = "#595959"
export const HAIRLINE = "#e5e5e5"
export const SURFACE = "#f5f5f5"
const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
export const MONO =
  "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace"

/** Everything that reaches the HTML goes through this: names are user input. */
export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

/** Wraps already-escaped body markup in the shared page. */
export function emailPage(bodyHtml: string) {
  return `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#ffffff;font-family:${FONT};color:${INK};">
    <div style="max-width:420px;margin:0 auto;">
      <p style="margin:0 0 24px;font-size:14px;font-weight:600;">${escapeHtml(APP_NAME)}</p>
${bodyHtml}
      <hr style="border:0;border-top:1px solid ${HAIRLINE};margin:0 0 16px;" />
      <p style="margin:0;font-size:12px;color:${MUTED};">Este e-mail foi enviado automaticamente; não é preciso responder.</p>
    </div>
  </body>
</html>`
}
