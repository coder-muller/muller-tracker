import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@workspace/ui/components/avatar"
import { cn } from "@workspace/ui/lib/utils"

import { monogram } from "@/lib/workspaces/logo"

const SIZES = {
  sm: "size-6 text-[10px]",
  md: "size-8 text-xs",
  lg: "size-10 text-sm",
} as const

/** A person: their photo, or initials when there is none (or it fails). */
export function MemberAvatar({
  name,
  image,
  size = "md",
  className,
}: {
  name: string
  image?: string | null | undefined
  size?: keyof typeof SIZES
  className?: string
}) {
  return (
    <Avatar className={cn(SIZES[size], className)}>
      {image ? (
        <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />
      ) : null}
      <AvatarFallback className="font-medium tracking-tight" aria-hidden>
        {monogram(name)}
      </AvatarFallback>
    </Avatar>
  )
}
