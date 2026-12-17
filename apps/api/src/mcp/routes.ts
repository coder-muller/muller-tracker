import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { Hono, type Context } from "hono"

import { verifyAgentKey } from "../tasks/agent-keys"
import { createMcpServer } from "./tools"

/** A JSON-RPC error body, which is what MCP clients know how to read. */
function rpcError(
  c: Context,
  status: 401 | 403 | 405 | 429,
  code: number,
  message: string,
  headers: Record<string, string> = {}
) {
  return c.json(
    { jsonrpc: "2.0", error: { code, message }, id: null },
    status,
    headers
  )
}

/**
 * The Streamable HTTP transport insists the client accepts both JSON and an
 * event stream, though this server only ever answers JSON. A client that
 * forgets the second type (curl, a small script) is let in anyway.
 */
function withAcceptHeader(request: Request) {
  const accept = request.headers.get("accept") ?? ""
  if (
    accept.includes("application/json") &&
    accept.includes("text/event-stream")
  ) {
    return request
  }
  const headers = new Headers(request.headers)
  headers.set("accept", "application/json, text/event-stream")
  return new Request(request, { headers })
}

/**
 * The MCP server agents use (`POST /api/mcp`), authenticated with
 * `Authorization: Bearer <agent key>`. Stateless: every request is verified,
 * answered by a fresh server and forgotten, so any API process can serve any
 * call. The workspace is the key's, and so is the identity in the history.
 */
export const mcpRoutes = new Hono().all("/", async (c) => {
  const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")
  if (!bearer?.[1]) {
    return rpcError(
      c,
      401,
      -32001,
      "Send your agent key as 'Authorization: Bearer <key>'. Keys are made in Settings > Agentes.",
      {
        "WWW-Authenticate": 'Bearer realm="muller-tracker"',
      }
    )
  }

  const verified = await verifyAgentKey(bearer[1])
  if ("status" in verified) {
    const headers: Record<string, string> =
      verified.status === 401
        ? {
            "WWW-Authenticate":
              'Bearer realm="muller-tracker", error="invalid_token"',
          }
        : verified.retryAfterSeconds
          ? { "Retry-After": String(verified.retryAfterSeconds) }
          : {}
    return rpcError(c, verified.status, -32001, verified.message, headers)
  }

  // No sessions and no server-sent stream: only POST carries calls.
  if (c.req.method !== "POST") {
    return rpcError(
      c,
      405,
      -32000,
      "This server is stateless: send JSON-RPC requests with POST.",
      {
        Allow: "POST",
      }
    )
  }

  const server = createMcpServer({
    organizationId: verified.workspaceId,
    actor: {
      type: "agent",
      keyId: verified.keyId,
      userId: verified.userId,
      name: verified.name,
    },
  })
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  })
  try {
    await server.connect(transport)
    return await transport.handleRequest(withAcceptHeader(c.req.raw))
  } finally {
    await server.close()
  }
})
