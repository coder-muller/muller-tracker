import { existsSync } from "node:fs"
import { join, resolve } from "node:path"

import { getEnv } from "./env"
import { r2Origin } from "./images/r2"
import { startRealtimeListener } from "./realtime/listener"
import { createServer } from "./server"
import { startLeaseSweep } from "./tasks/sweep"

// Fail at boot, not on the first sign-up, when the environment is wrong
// (e.g. production left on EMAIL_DELIVERY=console).
const env = getEnv()
console.info(`[email] delivery: ${env.EMAIL_DELIVERY}`)

const port = Number(process.env.PORT || 3000)

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`)
}

const webDist = process.env.WEB_DIST ? resolve(process.env.WEB_DIST) : undefined

if (webDist && !existsSync(join(webDist, "index.html"))) {
  throw new Error(`Invalid WEB_DIST: no index.html in ${webDist}`)
}

// One dedicated LISTEN connection per process fans every change out to the
// streams this process holds, whichever process served the mutation.
startRealtimeListener()

// Claims are 30-minute leases: once a minute, one process (an advisory lock
// decides which) sends tasks whose lease ran out back to "A fazer".
startLeaseSweep()

export default {
  port,
  fetch: createServer({
    webDist,
    uploadOrigin: r2Origin(env.R2_ACCOUNT_ID),
  }).fetch,
}
