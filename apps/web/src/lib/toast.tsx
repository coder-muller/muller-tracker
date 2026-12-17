/**
 * The one place the web imports `sonner` from. The `Toaster` itself is
 * `AppToaster`; screens call `toast(...)`, `toast.success(...)`,
 * `toast.error(...)` and `toast.loading(...)` from here. Every toast is drawn
 * by `ToastCard` (`toast.custom`), so Sonner keeps the stack, the swipe and
 * the timer while the look is the app's own. The options a call can pass are
 * Sonner's: `id` (the same id updates a toast in place, e.g. loading → done),
 * `description`, `action`, `duration`, `onDismiss`, `onAutoClose`…
 *
 * Policy: say what happened only when the screen does not already show it
 * (a dialog closing, a row appearing or a page opening are their own
 * confirmation), and offer an action (`toast.withAction`) when the person
 * can reasonably take it back.
 */
import { isValidElement, type ReactNode } from "react"
import { toast as sonner, type ExternalToast } from "sonner"

import {
  ToastCard,
  type ToastAction,
  type ToastKind,
} from "@/components/toast/toast-card"

/** How long a toast stays when the call does not say; the Toaster uses it too. */
export const TOAST_DURATION = 4000

/** A failure stays longer: it is read slower, and often says what to do next. */
export const TOAST_ERROR_DURATION = 8000

type Options = ExternalToast

/** What `toast.withAction` takes: the words, one optional action, and the usual options. */
type ActionToastOptions = Omit<Options, "action"> & {
  /** The kind of toast; `success` unless told otherwise. */
  kind?: Exclude<ToastKind, "loading">
  /** The one thing the person can do about it, e.g. `{ label: "Desfazer", onClick }`. */
  action?: ToastAction
}

/** Sonner's action is either `{ label, onClick }` or a ready element; only the first has a place here. */
function actionOf(action: Options["action"]): ToastAction | undefined {
  if (!action || isValidElement(action)) return undefined
  if (typeof action === "object" && "label" in action && "onClick" in action) {
    return { label: action.label, onClick: action.onClick }
  }
  return undefined
}

/** The time on screen: what the call asked, forever while loading, longer for an error. */
export function toastDuration(kind: ToastKind, duration?: number) {
  if (duration !== undefined) return duration
  if (kind === "loading") return Number.POSITIVE_INFINITY
  return kind === "error" ? TOAST_ERROR_DURATION : TOAST_DURATION
}

function show(kind: ToastKind, message: ReactNode, options: Options = {}) {
  const { description, action, duration, ...rest } = options
  // An action ("Desfazer") needs a little longer to be reached.
  const time = toastDuration(kind, duration ?? (action ? 6000 : undefined))
  const stamp = Date.now()
  return sonner.custom(
    (id) => (
      <ToastCard
        id={id}
        kind={kind}
        title={message}
        description={
          typeof description === "function" ? description() : description
        }
        action={actionOf(action)}
        duration={time}
        stamp={stamp}
      />
    ),
    { ...rest, duration: time }
  )
}

/** An empty message (a failure handled elsewhere, e.g. a refresh) shows nothing. */
function error(message: ReactNode, options?: Options) {
  if (message === "") {
    // A loading toast under this id must not spin forever.
    if (options?.id !== undefined) sonner.dismiss(options.id)
    return undefined
  }
  return show("error", message, options)
}

/**
 * A message with an optional action, typed: the helper for "Desfazer" and the
 * like. A toast with an action waits a little longer, so it can be reached.
 */
function withAction(
  message: ReactNode,
  { kind = "success", action, ...options }: ActionToastOptions = {}
) {
  if (kind === "error") return error(message, { ...options, action })
  return show(kind, message, {
    duration: action ? 6000 : undefined,
    ...options,
    action,
  })
}

export const toast = Object.assign(
  (message: ReactNode, options?: Options) => show("default", message, options),
  sonner,
  {
    success: (message: ReactNode, options?: Options) =>
      show("success", message, options),
    error,
    loading: (message: ReactNode, options?: Options) =>
      show("loading", message, options),
    info: (message: ReactNode, options?: Options) =>
      show("default", message, options),
    warning: (message: ReactNode, options?: Options) =>
      show("error", message, options),
    withAction,
  }
)
