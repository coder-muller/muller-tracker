import type { ReactNode } from "react"
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router"
import { IconArrowLeft } from "@tabler/icons-react"

const BACK =
  "-ml-2.5 inline-flex h-10 items-center gap-2 rounded-lg px-2.5 text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-11"

/**
 * The frame of the pages that are yours, apart from the workspace (your
 * account, your invitations): one column under the app header (the same on a
 * desk and on a phone), with the way back on top: to wherever you came from,
 * or to the home when this page was opened directly (a bookmark, a link in an
 * e-mail).
 */
export function OwnPageFrame({ children }: { children: ReactNode }) {
  const router = useRouter()
  const canGoBack = useCanGoBack()

  return (
    <div className="flex-1 px-4 py-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] md:px-10 md:py-10">
      <div className="mx-auto mb-4 w-full max-w-2xl">
        {canGoBack ? (
          <button
            type="button"
            className={BACK}
            onClick={() => router.history.back()}
          >
            <IconArrowLeft aria-hidden className="size-4" />
            Voltar
          </button>
        ) : (
          <Link to="/inbox" className={BACK}>
            <IconArrowLeft aria-hidden className="size-4" />
            Voltar ao app
          </Link>
        )}
      </div>
      {children}
    </div>
  )
}
