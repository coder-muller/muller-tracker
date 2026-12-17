import { useState } from "react"
import { IconPlus } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { ArchiveProjectDialog } from "@/components/projects/archive-project-dialog"
import {
  LazyProjectDialog,
  preloadProjectDialog,
} from "@/components/projects/lazy-project-dialog"
import { ProjectLogo } from "@/components/projects/project-logo"
import { SettingsSection } from "@/components/workspaces/settings-section"
import { PageContainer } from "@/components/workspaces/page-container"
import { PageHeader } from "@/components/workspaces/page-header"
import { useProjects } from "@/lib/tasks/queries"
import type { Project } from "@/lib/tasks/shared"
import { useCan } from "@/lib/workspaces/queries"

/** Settings › Projetos: rename, redraw the mark of, or archive a project. */
export function ProjectsSettingsPage() {
  const projects = useProjects()
  const canCreate = useCan("project", "create")
  const canEdit = useCan("project", "update")
  const canArchive = useCan("project", "archive")
  const [dialog, setDialog] = useState<{
    open: boolean
    project: Project | undefined
    nonce: number
  }>({ open: false, project: undefined, nonce: 0 })
  const [archiving, setArchiving] = useState<Project | null>(null)

  function open(project?: Project) {
    setDialog((current) => ({ open: true, project, nonce: current.nonce + 1 }))
  }

  return (
    <PageContainer>
      <PageHeader
        title="Projetos"
        description="Cada projeto reúne as tarefas de um app. A sigla dá o nome das tarefas, como CAL-14."
        actions={
          canCreate ? (
            <Button
              onPointerEnter={preloadProjectDialog}
              onFocus={preloadProjectDialog}
              onClick={() => open()}
            >
              <IconPlus className="size-4" />
              Novo projeto
            </Button>
          ) : null
        }
      />
      <SettingsSection title="Projetos do workspace">
        {projects.isPending ? (
          <ul className="divide-y" aria-hidden>
            {[0, 1, 2].map((index) => (
              <li key={index} className="flex h-16 items-center gap-3 px-5">
                <Skeleton className="size-8 rounded-lg" />
                <Skeleton className="h-4 w-40" />
              </li>
            ))}
          </ul>
        ) : projects.isError ? (
          <div className="flex items-center gap-3 px-5 py-4 text-[13px] text-muted-foreground">
            Não foi possível carregar os projetos.
            <Button
              variant="outline"
              size="sm"
              onClick={() => void projects.refetch()}
            >
              Tentar de novo
            </Button>
          </div>
        ) : projects.data.length === 0 ? (
          <p className="px-5 py-6 text-center text-[13px] text-muted-foreground">
            Nenhum projeto ainda.
          </p>
        ) : (
          <ul className="divide-y">
            {projects.data.map((project) => (
              <li
                key={project.id}
                className="flex items-center gap-3 px-4 py-3 sm:px-5"
              >
                <ProjectLogo project={project} size="md" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    {project.name}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {project.key}
                  </span>
                </div>
                {canEdit ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPointerEnter={preloadProjectDialog}
                    onClick={() => open(project)}
                    aria-label={`Editar ${project.name}`}
                  >
                    Editar
                  </Button>
                ) : null}
                {canArchive ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    onClick={() => setArchiving(project)}
                    aria-label={`Arquivar ${project.name}`}
                  >
                    Arquivar
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>

      <LazyProjectDialog
        key={dialog.nonce}
        open={dialog.open}
        onOpenChange={(next) =>
          setDialog((current) => ({ ...current, open: next }))
        }
        project={dialog.project}
      />
      <ArchiveProjectDialog
        project={archiving}
        onOpenChange={(next) => (next ? null : setArchiving(null))}
        onArchived={() => undefined}
      />
    </PageContainer>
  )
}
