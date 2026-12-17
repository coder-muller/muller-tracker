import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@workspace/ui/components/avatar"
import { cn } from "@workspace/ui/lib/utils"

import {
  markOrFallback,
  WorkspaceMark,
  type Mark,
} from "@/components/workspaces/workspace-mark"

/** Edge, corner radius and the air around the drawn mark, per size. */
const SIZES = {
  xs: { tile: "size-5 rounded-md after:rounded-md", pad: "p-[3px]" },
  sm: { tile: "size-6 rounded-md after:rounded-md", pad: "p-[3px]" },
  md: { tile: "size-8 rounded-lg after:rounded-lg", pad: "p-1" },
  lg: { tile: "size-10 rounded-lg after:rounded-lg", pad: "p-1" },
  xl: { tile: "size-14 rounded-xl after:rounded-xl", pad: "p-1.5" },
  "2xl": { tile: "size-16 rounded-2xl after:rounded-2xl", pad: "p-2" },
  "3xl": { tile: "size-20 rounded-2xl after:rounded-2xl", pad: "p-2.5" },
} as const

export type WorkspaceLogoSize = keyof typeof SIZES

/**
 * A workspace's logo: the uploaded picture when there is one, otherwise its
 * drawn mark on a card tile. The mark also stands in while the picture loads
 * or fails, so the slot never goes empty or shows a broken image. Decorative:
 * the name is always written next to it.
 */
export function WorkspaceLogo({
  name,
  logo,
  mark,
  size = "md",
  className,
}: {
  name: string
  /** The uploaded picture; it wins over the mark. */
  logo?: string | null | undefined
  mark?: Mark | null | undefined
  size?: WorkspaceLogoSize
  className?: string
}) {
  return (
    <Avatar className={cn(SIZES[size].tile, className)}>
      {logo ? (
        <AvatarImage
          src={logo}
          alt=""
          // Logos are arbitrary third-party URLs: do not leak the app's address.
          referrerPolicy="no-referrer"
          className="rounded-[inherit]"
        />
      ) : null}
      <AvatarFallback
        aria-hidden
        className={cn("rounded-[inherit] bg-card", SIZES[size].pad)}
      >
        <WorkspaceMark
          mark={markOrFallback(mark)}
          name={name}
          className="size-full"
        />
      </AvatarFallback>
    </Avatar>
  )
}
