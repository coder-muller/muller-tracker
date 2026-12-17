import type { AuditPage } from "api/audit-shared"

import { api, unwrap } from "@/lib/api"
import { AGENT_ACTOR_PREFIX, type AuditSearch } from "@/lib/audit/search"
import { workspaceRequest } from "@/lib/workspaces/request"

function actorQuery(actor: string | undefined) {
  if (!actor) return {}
  return actor.startsWith(AGENT_ACTOR_PREFIX)
    ? { agentId: actor.slice(AGENT_ACTOR_PREFIX.length) }
    : { actorId: actor }
}

/**
 * One page of the log. The request names its workspace, so a screen that has
 * not caught up with a switch never reads another workspace's log.
 */
export function fetchAuditPage(
  workspaceId: string,
  filters: AuditSearch,
  cursor: string | null,
  signal?: AbortSignal
): Promise<AuditPage> {
  return unwrap(
    api.api.workspaces.audit.$get(
      {
        query: {
          ...(filters.risk ? { risk: filters.risk } : {}),
          ...(filters.domain ? { domain: filters.domain } : {}),
          ...actorQuery(filters.actor),
          ...(cursor ? { cursor } : {}),
        },
      },
      workspaceRequest(workspaceId, signal)
    )
  )
}
