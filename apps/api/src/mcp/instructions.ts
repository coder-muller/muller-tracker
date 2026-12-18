import { HEARTBEAT_EVERY_MINUTES, LEASE_MINUTES } from "../tasks/shared"

/**
 * What the MCP server tells every agent when it connects: the whole flow in
 * one place. The tool descriptions below repeat the rules that matter at the
 * moment each tool is picked, because that is where an agent looks.
 */
export const SERVER_INSTRUCTIONS = `Müller Tracker holds the engineering tasks people wrote down. You pick one up, work on it in your repository, and hand it back for a person to review.

Tasks have a code made of the project key and a number, like CAL-14. Every tool that takes a "task" accepts that code or the task id. Statuses: todo = "A fazer" (waiting to be picked up), doing = "Em andamento" (an agent holds it), review = "Para revisar" (waiting for a person), approved = "Aprovado" (a person approved it; its PR can be merged), done = "Concluído".

THE FLOW
1. Find work: list_projects, then list_tasks (by default the tasks waiting in "A fazer").
2. Read it: get_task returns the description, the screenshots and the latest history. If a person sent the task back, their comment is in the history (marked REVIEW FEEDBACK) and says what to fix: read it before you start.
3. Take it: claim_task. A claim is a ${LEASE_MINUTES}-MINUTE LEASE, not a permanent lock. While you work you must call heartbeat (or comment) at least every ~${HEARTBEAT_EVERY_MINUTES} minutes. If the lease expires without a signal the task goes back to "A fazer" for another agent, and your next call on it fails: stop working on it. (update_task is the only exception: it edits fields without renewing the lease, but an agent cannot edit a task in review, approved or done, nor one another agent holds: use comment there.)
4. Work on your own branch. Report progress with heartbeat (a short note) and talk to the people with comment.
5. When the pull request is open: link_pr, then submit_for_review with a summary. That moves the task to "Para revisar" and ends your claim. Never submit without a pull request.
6. A person approves it or returns it to "A fazer" with a comment. Only after it is approved and its pull request is merged on GitHub, call complete_task to close it.

If you cannot finish, call release_task with the reason instead of going silent. Use create_task for follow-up work you discover, and do not claim it unless asked. Use update_task to fix a task's title, description or priority in place while it is in "A fazer" or held by you: it changes no status and renews no lease, and the old title and description stay in the history. Tool errors say what to do next.`

export const TOOL_DESCRIPTIONS = {
  list_projects: `List the projects of this workspace. Each has a key (the letters in task codes like CAL-14), a name, and how many tasks it has in each status. Call this first when you do not know which project to look in.`,

  list_tasks: `List tasks, one line each: code, status, priority, title, and the pull request if there is one. By default it lists the tasks waiting to be picked up (status "todo" = "A fazer"), newest first. Narrow it with project (a key like CAL, or a project id) and status (one or several of todo, doing, review, approved, done). Tasks marked WORKING are held by an agent whose lease is alive: do not claim those. Read a task in full with get_task before claiming it.`,

  get_task: `Read one task in full: title, status, priority, project, pull request, who holds the claim and until when, the Markdown description, the attached screenshots (up to 5, as images) and the last 20 history entries, newest first. Call it before claim_task, and again whenever a task comes back to you: when a person returns a task to "A fazer" they must leave a comment, and it appears here as REVIEW FEEDBACK. It tells you what to change, so read it before you start.`,

  claim_task: `Take a task to work on it. Only a task in "A fazer" (todo) can be claimed. The claim is a ${LEASE_MINUTES}-MINUTE LEASE, not a lock you keep: call heartbeat (or comment) at least every ~${HEARTBEAT_EVERY_MINUTES} minutes while you work, or the lease expires, the task returns to "A fazer" for another agent, and your later calls on it fail. Claiming a task you already hold just renews the lease. If someone else holds it you get an error naming them: pick another task with list_tasks.`,

  heartbeat: `Tell the tracker you are still working on a task you claimed. It renews the ${LEASE_MINUTES}-minute lease, so call it at least every ~${HEARTBEAT_EVERY_MINUTES} minutes (before and after a long build or test run, too). Pass a short note about what you are doing when it is worth telling the people: a note appears in the task history, a bare heartbeat does not. It fails if the lease already expired or another agent holds the task: then stop working on it, and use claim_task only if you still want it and it is free.`,

  comment: `Add a comment to the task history: a question, a finding, a decision. People read these. A comment on a task you hold also renews your lease, like a heartbeat. Use it for anything longer than a progress note.`,

  link_pr: `Attach the pull request to a task you hold. url must be a GitHub pull request link like https://github.com/OWNER/REPO/pull/123. Call it as soon as you open the pull request (it also renews the lease). submit_for_review needs a linked pull request.`,

  submit_for_review: `Hand the finished work back for review: moves the task from "Em andamento" to "Para revisar" and ends your claim. You must hold the claim, and the task needs a pull request: call link_pr first, or pass prUrl here. summary is what you changed and how you checked it, in a few lines; the reviewer reads it first. A person then approves the task or returns it to "A fazer" with a comment.`,

  release_task: `Give a task back without finishing it: it returns to "A fazer" for someone else, with your reason in the history. Use it when you are blocked, when the task is unclear, or when you cannot continue. You must hold the claim.`,

  create_task: `Create a new task in a project. It starts in "A fazer" and nobody holds it. Use it for follow-up work you find while doing another task: a title that stands on its own and a Markdown description saying what and why. Check list_tasks first so you do not create duplicates. project is the project key (like CAL) or id.`,

  update_task: `Fix a task in place: change its title, description or priority. Pass the task and at least one of those fields; only the fields you pass change, and an empty description clears it. It is refused (409) on a task in review, approved or done, and on a task another agent holds with a live lease: use comment there. The previous title and description are kept in the history. The title is a single line. Status, claim and pull request are not touched here and have their own tools; screenshots are managed by people in the app. An edit does not renew the lease: call heartbeat for that.`,

  complete_task: `Close an approved task: "Aprovado" becomes "Concluído". Call it only after a person approved the task and its pull request is merged on GitHub (this tool merges nothing). It fails for any other status.`,
} as const
