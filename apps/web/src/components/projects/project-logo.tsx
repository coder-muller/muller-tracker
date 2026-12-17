import { cn } from "@workspace/ui/lib/utils"

import {
  WorkspaceLogo,
  type WorkspaceLogoSize,
} from "@/components/workspaces/workspace-logo"
import type { Project } from "@/lib/tasks/shared"

/**
 * A project's mark (or its uploaded logo) in a small tile. It is the same
 * drawing as a workspace's, so one picker serves both.
 */
export function ProjectLogo({
  project,
  size = "xs",
  className,
}: {
  project: Pick<Project, "name" | "logo" | "mark">
  size?: WorkspaceLogoSize
  className?: string
}) {
  return (
    <WorkspaceLogo
      name={project.name}
      logo={project.logo}
      mark={project.mark}
      size={size}
      className={cn("shrink-0", className)}
    />
  )
}
