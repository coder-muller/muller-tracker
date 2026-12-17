import type { ErrorComponentProps } from "@tanstack/react-router"
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"

import { Button } from "@workspace/ui/components/button"

import { LogoMark } from "@/components/logo"
import { reloadOnChunkError } from "@/lib/chunk-reload"

/**
 * A guard or loader failed (the network dropped, the server answered 5xx).
 * That is not "signed out": nothing is redirected, the person can try again.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()

  // A chunk that no longer exists means a newer deploy: reload to get it
  // (once; if that fails the screen below stays).
  useEffect(() => {
    reloadOnChunkError(error)
  }, [error])

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-8 px-6 text-center">
      <LogoMark className="size-9 text-foreground" />
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold text-balance sm:text-[1.75rem]">
          Não foi possível carregar
        </h1>
        <p className="text-sm text-pretty text-muted-foreground sm:text-base">
          Verifique sua conexão e tente de novo.
        </p>
      </div>
      <Button
        size="lg"
        className="h-11 rounded-lg px-5"
        onClick={() => {
          reset()
          void router.invalidate()
        }}
      >
        Tentar de novo
      </Button>
    </main>
  )
}
