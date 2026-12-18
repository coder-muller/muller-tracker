import { useCallback, useMemo, useRef } from "react"
import { getRouteApi } from "@tanstack/react-router"
import { IconFilterOff, IconHistory } from "@tabler/icons-react"
import { LazyMotion, domAnimation } from "motion/react"

import { Button } from "@workspace/ui/components/button"

import { AuditFilters } from "@/components/settings/audit/audit-filters"
import { AuditList } from "@/components/settings/audit/audit-list"
import { AuditSkeleton } from "@/components/settings/audit/audit-skeleton"
import { minuteToDate, useMinute } from "@/hooks/use-clock"
import { EmptyState } from "@/components/workspaces/empty-state"
import { PageContainer } from "@/components/workspaces/page-container"
import { PageHeader } from "@/components/workspaces/page-header"
import { apiErrorMessage } from "@/lib/api"
import { useAuditAgents, useAuditLog } from "@/lib/audit/queries"
import type { AuditSearch } from "@/lib/audit/search"
import { useSessionUser } from "@/lib/auth/use-session-user"
import { useWorkspaceMembers } from "@/lib/workspaces/queries"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

const route = getRouteApi("/_authed/_shell/settings/audit")

/**
 * Configurações › Auditoria: everything that was created, changed and deleted
 * in the workspace, newest first. The filters are the URL's search, so a view can
 * be shared and survives a reload; changing one replaces the history entry
 * instead of adding one per click.
 */
export function AuditPage() {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const viewerId = useSessionUser()?.id ?? null
  const minute = useMinute()
  // One Date per minute, so the day grouping below holds between renders.
  const now = useMemo(() => minuteToDate(minute), [minute])
  const workspaceId = useActiveWorkspaceId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const members = useWorkspaceMembers().data?.members
  const agents = useAuditAgents().data

  const log = useAuditLog(search)
  const { fetchNextPage } = log

  const entries = useMemo(() => {
    // A page refetched while another write landed can repeat a row.
    const seen = new Map(
      (log.data?.pages ?? []).flatMap((page) =>
        page.entries.map((entry) => [entry.id, entry] as const)
      )
    )
    return [...seen.values()]
  }, [log.data])

  const filterKey = `${workspaceId ?? ""}:${JSON.stringify(search)}`
  const filtered = Object.keys(search).length > 0

  const change = useCallback(
    (patch: AuditSearch) => {
      void navigate({
        search: (previous) => ({ ...previous, ...patch }),
        replace: true,
      })
    },
    [navigate]
  )
  const clear = useCallback(() => {
    void navigate({ search: {}, replace: true })
    // "Limpar filtros" unmounts with the empty state it sits in.
    headingRef.current?.focus({ preventScroll: true })
  }, [navigate])
  const loadMore = useCallback(() => {
    void fetchNextPage()
  }, [fetchNextPage])

  const failed = log.isError && log.data === undefined
  // A filter just changed and its answer has not landed: the list kept from
  // before is on screen, unless it is empty, which would be the wrong answer.
  const waiting = log.isPlaceholderData && entries.length === 0

  return (
    <LazyMotion features={domAnimation} strict>
      <PageContainer>
        <PageHeader
          title="Auditoria"
          description="Tudo que foi criado, alterado e excluído no workspace."
        />

        <div className="flex flex-col gap-2.5">
          <AuditFilters
            search={search}
            members={members}
            agents={agents}
            headingRef={headingRef}
            onChange={change}
            onClear={clear}
          />

          {failed ? (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 rounded-xl border bg-card p-4 sm:p-6"
            >
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium">
                  Não foi possível carregar a auditoria
                </p>
                <p className="text-sm text-muted-foreground">
                  {apiErrorMessage(
                    log.error,
                    "Verifique sua conexão e tente de novo."
                  )}
                </p>
              </div>
              <Button
                variant="outline"
                className="max-md:h-11"
                onClick={() => void log.refetch()}
              >
                Tentar de novo
              </Button>
            </div>
          ) : log.isPending || waiting ? (
            <AuditSkeleton />
          ) : entries.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={IconFilterOff}
                title="Nenhum registro com esses filtros"
                description="Tente outro tipo ou outra pessoa, ou mostre todos os níveis de risco."
                action={
                  <Button
                    variant="outline"
                    className="max-md:h-11"
                    onClick={clear}
                  >
                    Limpar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={IconHistory}
                title="Nada registrado ainda"
                description="Quando alguém criar, alterar ou excluir algo no workspace, aparece aqui."
              />
            )
          ) : (
            <div className="mt-3">
              <AuditList
                entries={entries}
                filterKey={filterKey}
                ready={!log.isPlaceholderData}
                dimmed={log.isPlaceholderData}
                viewerId={viewerId}
                now={now}
                hasNextPage={log.hasNextPage}
                fetching={log.isFetching}
                fetchingMore={log.isFetchingNextPage}
                loadMoreFailed={log.isFetchNextPageError}
                onLoadMore={loadMore}
              />
            </div>
          )}
        </div>
      </PageContainer>
    </LazyMotion>
  )
}
