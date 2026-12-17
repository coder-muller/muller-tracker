/**
 * The one entrance of an auth page, as class strings over the
 * `--animate-entrance-*` tokens in globals.css. It plays once, when the
 * `_auth` layout first mounts, and is over in 360ms:
 *
 *   mark     Support     0ms  +220ms  fade + 4px rise, with the heading
 *   heading  Lead        0ms  +260ms  fade + 8px rise
 *   form     Support    60ms  +240ms  fade + 6px rise, overlaps the heading
 *   footer   Decoration 120ms +180ms  fade only
 *
 * Reduced motion: opacity only, 150ms, no delay.
 */
const REDUCED = "motion-reduce:animate-entrance-reduced"

export const ENTRANCE_MARK = `animate-entrance-mark [--rise:4px] ${REDUCED}`

export const ENTRANCE_LEAD = `animate-entrance-lead [--rise:8px] ${REDUCED}`

export const ENTRANCE_SUPPORT = `animate-entrance-support [--rise:6px] ${REDUCED}`

export const ENTRANCE_FOOTER = `animate-entrance-footer ${REDUCED}`

/** When the entrance is over and the layout stops carrying its classes. */
export const ENTRANCE_DONE_MS = 450
