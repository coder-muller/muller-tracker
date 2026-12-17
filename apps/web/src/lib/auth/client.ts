import { passkeyClient } from "@better-auth/passkey/client"
import { ac, memberRole, owner } from "api/workspaces-shared"
import { emailOTPClient, organizationClient } from "better-auth/client/plugins"
import { createAuthClient } from "better-auth/react"

/**
 * Same origin as the app: Vite proxies `/api` to the API, so no baseURL.
 *
 * The organization plugin mirrors the server's setup (same access control and
 * static roles), so its calls and inferred types match what the API accepts.
 * Only the owner is a distinct position; what a member may do is checked by
 * the API from each member's own access.
 */
export const authClient = createAuthClient({
  plugins: [
    emailOTPClient(),
    passkeyClient(),
    organizationClient({
      ac,
      roles: { owner, member: memberRole },
    }),
  ],
})
