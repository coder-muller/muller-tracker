import { createContext, useContext, useLayoutEffect } from "react"

export type AuthMarkKind = "logo" | "mail"

/** True while the page entrance plays: only the first mount of the layout. */
export const AuthEnteringContext = createContext(false)

/** Lets the step on screen pick the mark the layout shows above it. */
export const AuthMarkContext = createContext<(kind: AuthMarkKind) => void>(
  () => {}
)

export function useAuthEntering() {
  return useContext(AuthEnteringContext)
}

/**
 * The mark belongs to the layout (it stays still across steps and pages), but
 * the step decides which one it is: the logo, or the mail illustration while
 * a code is awaited. Set before paint, so it swaps with the step.
 */
export function useAuthMark(kind: AuthMarkKind) {
  const setMark = useContext(AuthMarkContext)

  useLayoutEffect(() => {
    setMark(kind)
  }, [kind, setMark])
}
