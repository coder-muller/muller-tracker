import { useState } from "react"

import { apiErrorMessage } from "@/lib/api"
import { returnToOf } from "@/lib/github/return"
import { toast } from "@/lib/toast"

/**
 * A GitHub flow that leaves the app: ask the API where to go (it knows the
 * state and where to come back to), then send the browser there. `pending`
 * stays on once it leaves, so the button cannot be pressed twice.
 */
export function useGithubFlow(start: (returnTo: string) => Promise<string>) {
  const [pending, setPending] = useState(false)

  async function go() {
    setPending(true)
    try {
      window.location.assign(await start(returnToOf(window.location)))
    } catch (error) {
      setPending(false)
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível abrir o GitHub. Tente de novo."
        )
      )
    }
  }

  return { pending, go }
}
