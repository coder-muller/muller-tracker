import { useEffect, useRef, useState } from "react"

import type { ImageOps } from "@/lib/images/image-ops"

import { randomLook, type WorkspaceLook } from "./mark-picker"

/** A freed picture may still be fading out on screen. */
const RELEASE_DELAY_MS = 600

function free(url: string | undefined) {
  if (url) window.setTimeout(() => URL.revokeObjectURL(url), RELEASE_DELAY_MS)
}

/**
 * The look of a workspace that does not exist yet: a random mark (so a person
 * who only types a name still gets a good one) and, if they choose, a cropped
 * picture kept in memory and uploaded once the workspace exists. `ops` plugs
 * into a quiet `useLogoEditor`.
 */
export function useLocalLook({
  initial,
  stored = null,
}: {
  /** Start from this look (editing a workspace) instead of a random mark. */
  initial?: WorkspaceLook
  /** The picture already stored, shown until another one is picked. */
  stored?: string | null
} = {}) {
  // Lazy: a plain call would draw a new random mark on every render.
  const [look, setLook] = useState<WorkspaceLook>(() => initial ?? randomLook())
  const [picked, setPicked] = useState<{ blob: Blob; url: string } | null>(null)
  const pickedRef = useRef(picked)

  useEffect(() => {
    pickedRef.current = picked
  })

  useEffect(
    () => () => {
      if (pickedRef.current) URL.revokeObjectURL(pickedRef.current.url)
    },
    []
  )

  const ops: ImageOps = {
    upload: (blob) => {
      free(pickedRef.current?.url)
      const url = URL.createObjectURL(blob)
      pickedRef.current = { blob, url }
      setPicked({ blob, url })
      // A picture just picked is the one the person wants.
      setLook((current) => ({ ...current, useLogo: true }))
      return Promise.resolve({ image: url, previousKey: null })
    },
  }

  return {
    look,
    setLook,
    /** The picture in memory (or the stored one), chosen or not. */
    value: picked?.url ?? stored,
    /** The cropped picture to upload after creation, only if it is chosen. */
    blob: look.useLogo ? (picked?.blob ?? null) : null,
    ops,
  }
}
