import { memberUserIds, userIdsByEmails } from "./audience"
import type { UserTopic } from "./message"
import { publishUsersFromRequest } from "./publish"

type Request = Parameters<typeof publishUsersFromRequest>[0]

/**
 * Tells every member's user room (their list of workspaces shows the change,
 * whichever workspace each tab is looking at). Never rejects.
 */
export async function publishToMembers(
  c: Request,
  workspaceId: string,
  topics: UserTopic[]
) {
  await publishUsersFromRequest(c, await memberUserIds(workspaceId), topics)
}

/**
 * Tells the inbox of whoever owns one of these addresses, if anyone does.
 * Never rejects.
 */
export async function publishToAddresses(
  c: Request,
  emails: readonly string[],
  topics: UserTopic[]
) {
  await publishUsersFromRequest(c, await userIdsByEmails(emails), topics)
}
