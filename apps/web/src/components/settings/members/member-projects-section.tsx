import { useId } from "react"

import { Checkbox } from "@workspace/ui/components/checkbox"
import { Switch } from "@workspace/ui/components/switch"
import { cn } from "@workspace/ui/lib/utils"

import { useProjects } from "@/lib/tasks/queries"
import { projectsSummary } from "@/lib/workspaces/member-access"
import { useUpdateMemberProjects } from "@/lib/workspaces/member-mutations"
import type { MemberProjects, WorkspaceMember } from "@/lib/workspaces/types"

function ProjectCheckRow({
  name,
  projectKey,
  checked,
  disabled,
  onChange,
}: {
  name: string
  projectKey: string
  checked: boolean
  disabled: boolean
  onChange: (next: boolean) => void
}) {
  const id = useId()
  return (
    <li className="bg-card">
      <label
        htmlFor={id}
        className={cn(
          "flex min-h-11 w-full items-center gap-3 px-3 py-2.5",
          disabled
            ? "cursor-not-allowed opacity-60"
            : "cursor-pointer active:bg-muted/70 [@media(hover:hover)]:hover:bg-muted/50"
        )}
      >
        <Checkbox
          id={id}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {name}
        </span>
        <span className="shrink-0 font-mono text-xs text-muted-foreground">
          {projectKey}
        </span>
      </label>
    </li>
  )
}

/**
 * "Acesso a projetos" of one member: every project, or only the ones ticked.
 * Saves as you click. Owners and members with full access always see every
 * project, so the panel does not render this for them.
 */
export function MemberProjectsSection({
  member,
  editable,
}: {
  member: WorkspaceMember
  editable: boolean
}) {
  const switchId = useId()
  const projectsQuery = useProjects()
  const save = useUpdateMemberProjects(member.id)
  const current: MemberProjects = member.projects ?? {
    allProjects: true,
    projectIds: [],
  }
  const projects = projectsQuery.data ?? []
  const picked = new Set(current.projectIds)

  // Until the projects are known, turning the limit on would save an empty
  // list: nothing can be changed yet.
  const ready = projectsQuery.data !== undefined
  const interactive = editable && ready
  const change = (next: MemberProjects) => {
    if (!interactive) return
    save.mutate(next)
  }

  return (
    <section aria-label="Acesso a projetos" className="flex flex-col">
      <div className="px-1 pb-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          Acesso a projetos
        </span>
      </div>
      <div className="overflow-hidden rounded-xl border">
        <label
          htmlFor={switchId}
          className={cn(
            "flex min-h-11 w-full items-start gap-3 bg-card px-3 py-2.5",
            interactive
              ? "cursor-pointer active:bg-muted/70 [@media(hover:hover)]:hover:bg-muted/50"
              : "cursor-not-allowed"
          )}
        >
          <span
            className={cn(
              "flex min-w-0 flex-1 flex-col gap-0.5",
              !interactive && "opacity-60"
            )}
          >
            <span className="text-sm font-medium">Todos os projetos</span>
            <span className="text-xs text-pretty text-muted-foreground">
              {current.allProjects
                ? "Vê todos os projetos do workspace, inclusive os novos."
                : "Só vê os projetos marcados. Projetos novos não entram sozinhos."}
            </span>
          </span>
          <Switch
            id={switchId}
            checked={current.allProjects}
            disabled={!interactive}
            onCheckedChange={(next) =>
              change(
                next
                  ? { allProjects: true, projectIds: [] }
                  : {
                      // Starts from what they see today; unticking narrows it.
                      allProjects: false,
                      projectIds: projects.map((project) => project.id),
                    }
              )
            }
            className="mt-0.5"
          />
        </label>

        {current.allProjects ? null : (
          <>
            <p
              aria-live="polite"
              className="border-t bg-muted/30 px-3 py-2 text-[13px] text-muted-foreground"
            >
              {projectsSummary(
                current,
                projectsQuery.data ? projects.length : null
              )}
            </p>
            {projects.length === 0 ? (
              <p className="border-t px-3 py-3 text-sm text-muted-foreground">
                Ainda não há projetos neste workspace.
              </p>
            ) : (
              <ul className="divide-y border-t">
                {projects.map((project) => (
                  <ProjectCheckRow
                    key={project.id}
                    name={project.name}
                    projectKey={project.key}
                    checked={picked.has(project.id)}
                    disabled={!interactive}
                    onChange={(next) =>
                      change({
                        allProjects: false,
                        projectIds: next
                          ? [...current.projectIds, project.id]
                          : current.projectIds.filter(
                              (id) => id !== project.id
                            ),
                      })
                    }
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  )
}
