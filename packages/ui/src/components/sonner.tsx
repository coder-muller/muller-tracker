"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"

/**
 * The app passes its own resolved theme; this package knows no provider.
 * Toasts draw themselves (the web's `ToastCard`), so no styles or icons here.
 */
const Toaster = ({ theme = "system", ...props }: ToasterProps) => {
  return <Sonner theme={theme} className="toaster group" {...props} />
}

export { Toaster }
