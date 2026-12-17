import { existsSync } from "node:fs"
import { join, resolve } from "node:path"

import { getEnv } from "./env"
import { createServer } from "./server"

// Fail at boot, not on the first request, when the environment is wrong.
getEnv()

const port = Number(process.env.PORT ?? 3000)

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`)
}

const webDist = process.env.WEB_DIST ? resolve(process.env.WEB_DIST) : undefined

if (webDist && !existsSync(join(webDist, "index.html"))) {
  throw new Error(`Invalid WEB_DIST: no index.html in ${webDist}`)
}

export default {
  port,
  fetch: createServer({ webDist }).fetch,
}
