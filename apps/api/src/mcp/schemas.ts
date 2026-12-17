import { z } from "zod"

import {
  DESCRIPTION_MAX,
  EVENT_BODY_MAX,
  PRIORITIES,
  TASK_STATUSES,
  TITLE_MAX,
  TITLE_SINGLE_LINE,
  TITLE_SINGLE_LINE_MESSAGE,
} from "../tasks/shared"

const task = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .describe("The task code (like CAL-14) or its id.")

const status = z.enum(TASK_STATUSES)

/**
 * The input of each tool. Kept apart from the handlers so they can be parsed
 * (and tested) without a server: the SDK validates calls with these same
 * schemas and answers a bad call itself, with the field that was wrong.
 */
export const toolInputs = {
  list_projects: z.object({}),

  list_tasks: z.object({
    project: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional()
      .describe("A project key (like CAL) or id. Omit for every project."),
    status: z
      .union([status, z.array(status).min(1).max(TASK_STATUSES.length)])
      .optional()
      .describe(
        'One status or a list: todo, doing, review, approved, done. Defaults to "todo" (waiting to be picked up).'
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("How many tasks to list (default 30, at most 100)."),
  }),

  get_task: z.object({ task }),

  claim_task: z.object({ task }),

  heartbeat: z.object({
    task,
    note: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .optional()
      .describe(
        "A short note on what you are doing; it is added to the task history."
      ),
  }),

  comment: z.object({
    task,
    body: z
      .string()
      .trim()
      .min(1)
      .max(EVENT_BODY_MAX)
      .describe("The comment, in Markdown."),
  }),

  link_pr: z.object({
    task,
    url: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe("The GitHub pull request URL."),
  }),

  submit_for_review: z.object({
    task,
    prUrl: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .optional()
      .describe("The pull request URL, if you have not called link_pr yet."),
    summary: z
      .string()
      .trim()
      .min(1)
      .max(EVENT_BODY_MAX)
      .describe(
        "What you changed and how you checked it, in a few lines of Markdown."
      ),
  }),

  release_task: z.object({
    task,
    reason: z
      .string()
      .trim()
      .min(1)
      .max(EVENT_BODY_MAX)
      .describe("Why you are giving the task back."),
  }),

  create_task: z.object({
    project: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .describe("The project key (like CAL) or id."),
    title: z
      .string()
      .trim()
      .min(1)
      .max(TITLE_MAX)
      .regex(TITLE_SINGLE_LINE, TITLE_SINGLE_LINE_MESSAGE),
    description: z
      .string()
      .max(DESCRIPTION_MAX)
      .optional()
      .describe("What and why, in Markdown."),
    priority: z.enum(PRIORITIES).optional(),
  }),

  update_task: z
    .strictObject({
      task,
      title: z
        .string()
        .trim()
        .min(1)
        .max(TITLE_MAX)
        .regex(TITLE_SINGLE_LINE, TITLE_SINGLE_LINE_MESSAGE)
        .optional()
        .describe("The new title, on a single line."),
      description: z
        .string()
        .max(DESCRIPTION_MAX)
        .optional()
        .describe(
          "The new description, in Markdown. An empty string clears it."
        ),
      priority: z.enum(PRIORITIES).optional().describe("The new priority."),
    })
    .refine(
      (patch) =>
        patch.title !== undefined ||
        patch.description !== undefined ||
        patch.priority !== undefined,
      {
        message:
          "Pass at least one of title, description or priority: update_task changes only the fields you give it.",
      }
    ),

  complete_task: z.object({ task }),
} as const

export type ToolName = keyof typeof toolInputs

/** The statuses `list_tasks` asks for: the one given, several, or "todo". */
export function statusesOf(
  value: z.infer<typeof toolInputs.list_tasks>["status"]
) {
  if (value === undefined) return ["todo" as const]
  return [...new Set(Array.isArray(value) ? value : [value])]
}

/**
 * Parses a tool's arguments the way the server does (for tests and tooling).
 * The overload keeps the parsed type of the tool named.
 */
export function parseToolInput<T extends ToolName>(
  name: T,
  input: unknown
): z.ZodSafeParseResult<z.output<(typeof toolInputs)[T]>>
export function parseToolInput(name: ToolName, input: unknown) {
  return toolInputs[name].safeParse(input)
}
