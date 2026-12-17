import type { SessionEnv } from "../http/session"
import { newId } from "./ids"
import type {
  AgentAvatar,
  AgentClient,
  EventKind,
  TaskEventData,
} from "./shared"

/** Who does something to a task: a person, an agent through its key, or the system. */
export type Actor =
  | { type: "user"; userId: string; name: string }
  | {
      type: "agent"
      keyId: string
      userId: string
      name: string
      /** How the key looks and the program that last used it, as of this call. */
      avatar: AgentAvatar
      client: AgentClient | null
    }
  | { type: "system"; name: string }

/** The signed-in person behind a request. */
export function userActor(c: { var: SessionEnv["Variables"] }): Actor {
  return { type: "user", userId: c.var.user.id, name: c.var.user.name }
}

export const SYSTEM_ACTOR: Actor = { type: "system", name: "Sistema" }

export type NewEvent = {
  kind: EventKind
  body?: string | null
  data?: TaskEventData | null
}

/** A `task_events` row for one event; ids are made here so they follow call order. */
export function eventRow(
  base: { organizationId: string; taskId: string; actor: Actor },
  event: NewEvent,
  at = new Date()
) {
  const { actor } = base
  return {
    id: newId(at.getTime()),
    organizationId: base.organizationId,
    taskId: base.taskId,
    actorType: actor.type,
    actorUserId: actor.type === "user" ? actor.userId : null,
    actorKeyId: actor.type === "agent" ? actor.keyId : null,
    actorName: actor.name,
    actorAvatar: actor.type === "agent" ? actor.avatar : null,
    actorClient: actor.type === "agent" ? actor.client : null,
    kind: event.kind,
    body: event.body ?? null,
    data: event.data ?? null,
    createdAt: at,
  }
}
