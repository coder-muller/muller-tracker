import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import { ZodError } from "zod"

import type { ProjectScope } from "../workspaces/project-scope"
import { getDb } from "../db"
import { ApiError } from "../http/errors"
import type { Actor } from "../tasks/actor"
import { announceTasksFromAgent } from "../tasks/announce"
import {
  attachDeliveryImages,
  deliveryUploadId,
  discardPrepared,
  prepareDeliveryImages,
  recordUploadSlot,
  releasePreparedTmp,
} from "../tasks/deliveries"
import { createUploadUrl } from "../images/service"
import {
  listActiveProjects,
  latestReturnEvent,
  listEvents,
  listTasks,
  loadTaskDetail,
  resolveProject,
  resolveTask,
} from "../tasks/queries"
import {
  addComment,
  claimTask,
  completeAsAgent,
  createTask,
  heartbeat,
  linkPr,
  releaseTask,
  submitForReview,
  updateTask,
} from "../tasks/service"
import {
  DELIVERY_IMAGES_MAX,
  HEARTBEAT_EVERY_MINUTES,
  LEASE_MINUTES,
  taskCode,
} from "../tasks/shared"
import {
  formatFields,
  formatProjects,
  formatTaskDetail,
  formatTaskList,
  statusText,
  when,
} from "./format"
import { loadTaskImages } from "./images"
import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./instructions"
import { statusesOf, toolInputs } from "./schemas"

/** What every call knows: the workspace of the key and the agent behind it. */
export type McpContext = {
  organizationId: string
  actor: Extract<Actor, { type: "agent" }>
  /**
   * The projects the key's owner sees: a key never sees more than the person
   * who made it (null for every project). A hidden task answers as missing.
   */
  projectScope: ProjectScope
}

const HISTORY_ENTRIES = 20

/** Sent when a delivery has no images: a reminder, never a block. */
const NO_IMAGES_REMINDER =
  "Reminder: you submitted without screenshots. If this change affects anything a person sees in the interface, upload screenshots of the result (upload_delivery_image: desktop and phone, light and dark when relevant) and attach them to this delivery with attach_delivery_images, each with a caption saying what it shows. You can do it now, while the task is in review. Changes with nothing to see (back end, tooling, docs) are fine without images."
const LIST_DEFAULT = 30

const text = (value: string): CallToolResult => ({
  content: [{ type: "text", text: value }],
})

/** A failed call, written for the agent: what went wrong and what to do next. */
function failure(error: unknown): CallToolResult {
  let message = "Something went wrong on the server. Try again in a moment."
  if (error instanceof ApiError) message = error.message
  else if (error instanceof ZodError) message = "The arguments are not valid."
  else console.error("[mcp] tool failed", error)
  return {
    isError: true,
    content: [{ type: "text", text: `Error: ${message}` }],
  }
}

async function guarded(run: () => Promise<CallToolResult>) {
  try {
    return await run()
  } catch (error) {
    return failure(error)
  }
}

const readOnly = { readOnlyHint: true, openWorldHint: false } as const
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
} as const

/** The MCP server for one request: stateless, so it is built and dropped each time. */
export function createMcpServer(context: McpContext) {
  const { organizationId, actor, projectScope } = context
  const db = getDb()
  const server = new McpServer(
    { name: "muller-tracker", version: "1.0.0" },
    { instructions: SERVER_INSTRUCTIONS }
  )

  /** Tell the web clients: only the task named, and the counts when it changed status. */
  const announce = (
    task: { id: string; projectId: string },
    counts = false,
    audit = false
  ) =>
    announceTasksFromAgent(organizationId, [task.projectId], [task.id], {
      counts,
      audit,
    })

  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description: TOOL_DESCRIPTIONS.list_projects,
      inputSchema: toolInputs.list_projects,
      annotations: readOnly,
    },
    () =>
      guarded(async () =>
        text(
          formatProjects(
            await listActiveProjects(db, organizationId, projectScope)
          )
        )
      )
  )

  server.registerTool(
    "list_tasks",
    {
      title: "List tasks",
      description: TOOL_DESCRIPTIONS.list_tasks,
      inputSchema: toolInputs.list_tasks,
      annotations: readOnly,
    },
    ({ project, status, limit }) =>
      guarded(async () => {
        const projects = await listActiveProjects(
          db,
          organizationId,
          projectScope
        )
        const wanted = project
          ? await resolveProject(db, organizationId, project, projectScope)
          : null
        const keys = new Map(projects.map((row) => [row.id, row.key]))
        const statuses = statusesOf(status)
        const wantedLimit = limit ?? LIST_DEFAULT
        const page = await listTasks(db, {
          organizationId,
          projectIds: wanted ? [wanted.id] : projects.map((row) => row.id),
          statuses,
          limit: wantedLimit,
        })
        return text(
          formatTaskList({
            rows: page.items,
            keyOf: (projectId) => keys.get(projectId) ?? "?",
            statuses,
            hasMore: page.nextCursor !== null,
          })
        )
      })
  )

  server.registerTool(
    "get_task",
    {
      title: "Read a task",
      description: TOOL_DESCRIPTIONS.get_task,
      inputSchema: toolInputs.get_task,
      annotations: readOnly,
    },
    ({ task }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const [detail, history, feedback, prints] = await Promise.all([
          loadTaskDetail(organizationId, ref.id, projectScope),
          listEvents(db, {
            organizationId,
            taskId: ref.id,
            limit: HISTORY_ENTRIES,
          }),
          latestReturnEvent(db, { organizationId, taskId: ref.id }),
          loadTaskImages(ref.id),
        ])
        return {
          content: [
            {
              type: "text" as const,
              text: formatTaskDetail({
                task: detail,
                events: history.items,
                feedback,
                eventCount: detail.eventCount,
                imageNotes: prints.notes,
              }),
            },
            ...prints.images,
          ],
        }
      })
  )

  server.registerTool(
    "claim_task",
    {
      title: "Claim a task",
      description: TOOL_DESCRIPTIONS.claim_task,
      inputSchema: toolInputs.claim_task,
      annotations: { ...writes, idempotentHint: true },
    },
    ({ task }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const claim = await claimTask({
          organizationId,
          taskId: ref.id,
          actor,
        })
        announce(ref, !claim.renewed, !claim.renewed)
        return text(
          `${claim.renewed ? "You already held" : "Claimed"} ${ref.code}. Your lease runs until ${when(claim.leaseExpiresAt)} (${LEASE_MINUTES} minutes from now).\n` +
            `Call heartbeat (or comment) at least every ~${HEARTBEAT_EVERY_MINUTES} minutes while you work, or the task goes back to "A fazer" and your next call on it fails.\n` +
            `If you have not read it yet, call get_task now (the history may hold review feedback). When the pull request is open: link_pr, then submit_for_review.`
        )
      })
  )

  server.registerTool(
    "heartbeat",
    {
      title: "Keep the claim alive",
      description: TOOL_DESCRIPTIONS.heartbeat,
      inputSchema: toolInputs.heartbeat,
      annotations: { ...writes, idempotentHint: true },
    },
    ({ task, note }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const result = await heartbeat({
          organizationId,
          taskId: ref.id,
          actor,
          note,
        })
        announce(ref)
        return text(
          `Lease on ${ref.code} renewed until ${when(result.leaseExpiresAt)}. Send the next signal within ~${HEARTBEAT_EVERY_MINUTES} minutes.${note ? " Your note was added to the history." : ""}`
        )
      })
  )

  server.registerTool(
    "comment",
    {
      title: "Comment on a task",
      description: TOOL_DESCRIPTIONS.comment,
      inputSchema: toolInputs.comment,
      annotations: writes,
    },
    ({ task, body }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const { leaseEnded } = await addComment({
          organizationId,
          taskId: ref.id,
          actor,
          body,
        })
        announce(ref)
        return text(
          leaseEnded
            ? `Comment added to ${ref.code}, but your lease had already expired: the task went back to "A fazer". Stop working on it; claim it again with claim_task only if it is still free.`
            : `Comment added to ${ref.code}. If you hold the task, its lease was renewed too.`
        )
      })
  )

  server.registerTool(
    "link_pr",
    {
      title: "Link the pull request",
      description: TOOL_DESCRIPTIONS.link_pr,
      inputSchema: toolInputs.link_pr,
      annotations: { ...writes, idempotentHint: true },
    },
    ({ task, url }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const result = await linkPr({
          organizationId,
          taskId: ref.id,
          actor,
          url,
        })
        announce(ref, false, true)
        return text(
          `Linked ${result.url} to ${ref.code} (the lease was renewed). When the work is ready, call submit_for_review with a summary.`
        )
      })
  )

  server.registerTool(
    "submit_for_review",
    {
      title: "Submit for review",
      description: TOOL_DESCRIPTIONS.submit_for_review,
      inputSchema: toolInputs.submit_for_review,
      annotations: writes,
    },
    ({ task, prUrl, summary, verified, not_verified, notes, images }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        // The files are checked and moved first (they live in R2, not in the
        // transaction); the rows follow, or the copies are dropped again.
        const prepared = await prepareDeliveryImages(
          { organizationId, taskId: ref.id, actor },
          images ?? []
        )
        let result: Awaited<ReturnType<typeof submitForReview>>
        try {
          result = await submitForReview({
            organizationId,
            taskId: ref.id,
            actor,
            prUrl,
            summary,
            delivery: {
              verified: verified ?? [],
              notVerified: not_verified ?? [],
              notes: notes ?? null,
              images: prepared,
            },
          })
        } catch (error) {
          await discardPrepared(prepared)
          throw error
        }
        await releasePreparedTmp(organizationId, prepared)
        announce(ref, true, true)
        return text(
          `${ref.code} is now ${statusText("review")} with ${result.prUrl}. Your claim ended: stop working on it.\n` +
            `A person will approve it or return it with a comment. If it comes back, get_task shows the REVIEW FEEDBACK.` +
            (prepared.length === 0 ? `\n\n${NO_IMAGES_REMINDER}` : "")
        )
      })
  )

  server.registerTool(
    "upload_delivery_image",
    {
      title: "Upload a delivery screenshot",
      description: TOOL_DESCRIPTIONS.upload_delivery_image,
      inputSchema: toolInputs.upload_delivery_image,
      annotations: writes,
    },
    ({ task, contentType, size }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const upload = await createUploadUrl({
          userId: actor.userId,
          slot: "delivery",
          ownerId: organizationId,
          contentType,
          size,
        })
        const id = deliveryUploadId(upload.key)
        await recordUploadSlot({
          organizationId,
          taskId: ref.id,
          actor,
          id,
          key: upload.key,
        })
        return text(
          `Upload slot for ${ref.code} (${contentType}, ${size} bytes). The URL works for 5 minutes and only accepts a file of exactly this size. Send it with this Content-Type: the type is checked after the upload, and a different one is refused.\n\n` +
            `id: ${id}\n` +
            `url: ${upload.url}\n` +
            `headers: Content-Type: ${contentType}\n\n` +
            `Send the file with:\n` +
            `curl -X PUT -H "Content-Type: ${contentType}" --data-binary @FILE "${upload.url}"\n\n` +
            `Then pass { "id": "${id}", "caption": "what it shows" } in submit_for_review's images (or attach_delivery_images if you already submitted). A delivery holds up to ${DELIVERY_IMAGES_MAX} images.`
        )
      })
  )

  server.registerTool(
    "attach_delivery_images",
    {
      title: "Add screenshots to the delivery",
      description: TOOL_DESCRIPTIONS.attach_delivery_images,
      inputSchema: toolInputs.attach_delivery_images,
      annotations: writes,
    },
    ({ task, images }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const prepared = await prepareDeliveryImages(
          { organizationId, taskId: ref.id, actor },
          images
        )
        let result: Awaited<ReturnType<typeof attachDeliveryImages>>
        try {
          result = await attachDeliveryImages({
            organizationId,
            taskId: ref.id,
            actor,
            images: prepared,
          })
        } catch (error) {
          await discardPrepared(prepared)
          throw error
        }
        await releasePreparedTmp(organizationId, prepared)
        announce(ref, false, true)
        return text(
          `Added ${prepared.length} image(s) to the delivery of ${ref.code} (round ${result.round}); it now has ${result.total}. The reviewer sees them at the top of the task.`
        )
      })
  )

  server.registerTool(
    "release_task",
    {
      title: "Give a task back",
      description: TOOL_DESCRIPTIONS.release_task,
      inputSchema: toolInputs.release_task,
      annotations: writes,
    },
    ({ task, reason }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        await releaseTask({ organizationId, taskId: ref.id, actor, reason })
        announce(ref, true, true)
        return text(
          `${ref.code} is back in ${statusText("todo")} and free for someone else. Your reason is in its history.`
        )
      })
  )

  server.registerTool(
    "create_task",
    {
      title: "Create a task",
      description: TOOL_DESCRIPTIONS.create_task,
      inputSchema: toolInputs.create_task,
      annotations: writes,
    },
    ({ project, title, description, priority }) =>
      guarded(async () => {
        const found = await resolveProject(
          db,
          organizationId,
          project,
          projectScope
        )
        const created = await createTask({
          organizationId,
          projectId: found.id,
          scope: projectScope,
          title,
          description,
          priority,
          actor,
        })
        announce(created, true, true)
        return text(
          `Created ${taskCode(found.key, created.number)} in ${found.name}, in ${statusText("todo")}, unclaimed. Claim it with claim_task only if you were asked to work on it.`
        )
      })
  )

  server.registerTool(
    "update_task",
    {
      title: "Edit a task",
      description: TOOL_DESCRIPTIONS.update_task,
      inputSchema: toolInputs.update_task,
      annotations: { ...writes, idempotentHint: true },
    },
    ({ task, title, description, priority }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        const result = await updateTask({
          organizationId,
          taskId: ref.id,
          actor,
          patch: { title, description, priority },
        })
        if (!result.changed) {
          return text(
            `Nothing changed on ${ref.code}: the fields you passed already have those values.`
          )
        }
        announce(ref)
        return text(
          `Updated ${ref.code}: ${formatFields(result.fields)}. Status, claim, pull request and screenshots are unchanged, and the lease was not renewed.`
        )
      })
  )

  server.registerTool(
    "complete_task",
    {
      title: "Complete a task",
      description: TOOL_DESCRIPTIONS.complete_task,
      inputSchema: toolInputs.complete_task,
      annotations: { ...writes, idempotentHint: true },
    },
    ({ task }) =>
      guarded(async () => {
        const ref = await resolveTask(db, organizationId, task, projectScope)
        await completeAsAgent({ organizationId, taskId: ref.id, actor })
        announce(ref, true, true)
        return text(`${ref.code} is now ${statusText("done")}.`)
      })
  )

  return server
}
