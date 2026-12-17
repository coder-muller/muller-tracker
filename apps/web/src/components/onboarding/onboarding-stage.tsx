import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"

import { cn } from "@workspace/ui/lib/utils"

import {
  ENTRANCE_DONE_MS,
  ENTRANCE_FOOTER,
  ENTRANCE_LEAD,
  ENTRANCE_MARK,
  ENTRANCE_SUPPORT,
} from "@/components/auth/auth-motion"
import { AuthHeading } from "@/components/auth/auth-shell"
import { AuthTextButton } from "@/components/auth/auth-link"
import { LogoMark } from "@/components/logo"
import { useSignOut } from "@/lib/account/mutations"
import { apiErrorMessage } from "@/lib/api"
import { useSessionUser } from "@/lib/auth/use-session-user"
import { toast } from "@/lib/toast"

/** True while the page entrance plays: the first moments after mounting. */
const EnteringContext = createContext(false)

export function useEntering() {
  const [entering, setEntering] = useState(true)

  useEffect(() => {
    const timer = window.setTimeout(() => setEntering(false), ENTRANCE_DONE_MS)
    return () => window.clearTimeout(timer)
  }, [])

  return entering
}

/**
 * The frame of onboarding: a calm centred column like the auth pages, the
 * mark above, and the "Não é você?" line on top. The line fades; the mark
 * and the first pane carry the page entrance (see auth-motion.ts).
 */
export function OnboardingShell({
  entering,
  children,
}: {
  entering: boolean
  children: ReactNode
}) {
  const user = useSessionUser()
  const signOut = useSignOut()

  return (
    <EnteringContext value={entering}>
      <main className="flex min-h-svh flex-col overflow-x-clip bg-background px-6 pt-[max(env(safe-area-inset-top),1.5rem)] pb-[max(env(safe-area-inset-bottom),1.5rem)]">
        <p
          className={cn(
            "mx-auto flex max-w-full items-baseline justify-center gap-1 text-center text-xs text-muted-foreground",
            entering && ENTRANCE_FOOTER
          )}
        >
          {user ? (
            <>
              <span className="truncate">Não é {user.email}?</span>
              <AuthTextButton
                className="shrink-0 text-xs font-medium text-foreground"
                disabled={signOut.isPending}
                onClick={() =>
                  signOut.mutate(undefined, {
                    onError: (error) =>
                      toast.error(
                        apiErrorMessage(
                          error,
                          "Não foi possível sair. Tente novamente."
                        )
                      ),
                  })
                }
              >
                Sair
              </AuthTextButton>
            </>
          ) : null}
        </p>

        <div className="flex flex-1 items-center justify-center py-8">
          <div className="flex w-full max-w-[24rem] flex-col gap-5">
            <div className="flex h-14 items-center justify-center">
              <LogoMark
                className={cn(
                  "size-9 text-foreground",
                  entering && ENTRANCE_MARK
                )}
              />
            </div>
            {children}
          </div>
        </div>
      </main>
    </EnteringContext>
  )
}

/**
 * One pane: heading, then content just behind it. The entrance only plays
 * on the first mount of the page; later panes arrive by StepTransition.
 */
export function OnboardingPane({
  title,
  description,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  children: ReactNode
}) {
  const entering = useContext(EnteringContext)

  return (
    <div className="flex flex-col gap-8">
      <div className={cn(entering && ENTRANCE_LEAD)}>
        <AuthHeading title={title} description={description} />
      </div>
      <div className={cn(entering && ENTRANCE_SUPPORT)}>{children}</div>
    </div>
  )
}
