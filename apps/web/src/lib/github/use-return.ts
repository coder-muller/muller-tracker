import { useEffect } from "react"
import { useRouter } from "@tanstack/react-router"

import { githubReturnOf, withoutGithubReturn } from "@/lib/github/return"
import { toast } from "@/lib/toast"

/** One toast per return, even if the effect runs twice (StrictMode). */
const RETURN_TOAST = "github-return"

/**
 * GitHub's callbacks send the browser back with `?github=…&reason=…`. Say what
 * happened once, then take the params off the address so a reload or a share
 * does not repeat it. Back on /admin the GitHub tab is where the app lives.
 */
export function useGithubReturn() {
  const router = useRouter()

  useEffect(() => {
    const result = githubReturnOf(window.location.search)
    if (!result) return
    let next = withoutGithubReturn(window.location.href)
    if (window.location.pathname === "/admin") {
      const url = new URL(next, window.location.origin)
      if (!url.searchParams.has("tab")) {
        url.searchParams.set("tab", "github")
        next = `${url.pathname}${url.search}${url.hash}`
      }
    }
    router.history.replace(next)
    if (result.kind === "success")
      toast.success(result.message, { id: RETURN_TOAST })
    else toast.error(result.message, { id: RETURN_TOAST })
  }, [router])
}
