import { apiKey } from "@better-auth/api-key"
import { passkey } from "@better-auth/passkey"
import { betterAuth } from "better-auth"
import { and, eq, or } from "drizzle-orm"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { admin } from "better-auth/plugins/admin"
import { emailOTP } from "better-auth/plugins/email-otp"
import { organization } from "better-auth/plugins/organization"

import {
  recordAudit,
  snapshotDelta,
  snapshotOf,
  workspaceUpdateChanges,
  type AuditInput,
} from "../audit/record"
import { ADMIN_ROLE } from "../admin/shared"
import {
  AGENT_KEY_NAME_MAX,
  AGENT_KEY_NAME_MIN,
  AGENT_KEY_PREFIX,
  AGENT_KEY_RATE_MAX,
  AGENT_KEY_RATE_WINDOW_MS,
} from "../tasks/agent-keys-shared"
import { getDb } from "../db"
import * as schema from "../db/schema"
import { sendInvitationEmail } from "../email/send-invitation-email"
import { sendOtpEmail } from "../email/send-otp-email"
import { getEnv } from "../env"
import { publishActivity } from "../realtime/publish"
import { resolveMemberContext } from "../workspaces/context"
import {
  findOldestWorkspaceId,
  isMember,
  repairActiveWorkspace,
} from "../workspaces/db"
import {
  loadOneMemberAccess,
  writeMemberAccess,
} from "../workspaces/member-access"
import { hasOwnerRole } from "../workspaces/permissions"
import {
  ac,
  ACCESS_PRESETS,
  canGrant,
  INVITATION_EXPIRES_IN_DAYS,
  presetOrBasic,
  defaultMarkFor,
  isMarkPalette,
  isMarkShape,
  sentMarkPalette,
  sentMarkShape,
  memberRole,
  owner,
  OWNER_ROLE,
  presetOf,
} from "../workspaces/shared"
import { assignSlug } from "../workspaces/slug"
import {
  assertNotSetByClient,
  validateNewWorkspaceLogo,
  validateWorkspaceFields,
} from "../workspaces/workspace-input"
import {
  isStrongPassword,
  OTP_EXPIRES_IN_SECONDS,
  OTP_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "./constants"
import {
  CHANGE_EMAIL_PATH,
  notifyOldEmail,
  rememberCurrentEmail,
} from "./email-change"
import {
  finishPasskeyRegistration,
  PASSKEY_REGISTER_OPTIONS_PATH,
  PASSKEY_UPDATE_PATH,
  PASSKEY_VERIFY_REGISTRATION_PATH,
  requirePasskeyGrant,
  requireValidPasskeyName,
} from "./passkey-hooks"
import { relyingParty } from "../account/passkey-confirmation"
import { invitationPresetInScope } from "./invitation-preset"
import {
  ACCEPT_INVITATION_PATH,
  rememberActiveWorkspace,
  restoreActiveWorkspace,
} from "./keep-active-workspace"
import { checkUserImage } from "./image-url"
import { checkUserName } from "./user-name"
import { OTP_ROUTES } from "./mask-otp-status"
import { announceAuthChange } from "./realtime-hooks"
import { sendWithinAddressLimit } from "./send-limits"
import {
  assertSignInAllowed,
  isCredentialFailure,
  recordSignInFailure,
  SIGN_IN_PATH,
} from "./sign-in-throttle"

/** Routes that set a new password, and the body field that carries it. */
const NEW_PASSWORD_FIELDS: Record<string, string> = {
  "/sign-up/email": "password",
  "/email-otp/reset-password": "password",
  "/change-password": "newPassword",
}

/** Anti-abuse cap on the workspaces one user can belong to. */
const WORKSPACE_LIMIT_PER_USER = 50
const SECONDS_PER_DAY = 24 * 60 * 60

/**
 * For hooks that run after better-auth already committed the change: a
 * failing audit write must not turn a done action into an error response.
 */
async function recordAuditSafely(build: () => Promise<AuditInput>) {
  try {
    await recordAudit(getDb(), await build())
  } catch (error) {
    console.error("[audit] could not record an entry", error)
  }
}

/** Name and image checks for any user write; each may hand back a normalized row. */
function checkUserFields<T extends Record<string, unknown>>(user: T) {
  const named = checkUserName(user)
  const row = named ? { ...user, ...named.data } : user
  const imaged = checkUserImage(row)
  const data = imaged?.data ?? named?.data
  return data ? { data: { ...row, ...data } } : undefined
}

function forbidden() {
  return APIError.from("FORBIDDEN", {
    code: "FORBIDDEN",
    message: "You are not allowed to do this",
  })
}

function createAuth() {
  const env = getEnv()
  return betterAuth({
    appName: "Müller Tracker",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [new URL(env.BETTER_AUTH_URL).origin],

    /**
     * Raw HTTP routes the browser must not call (`auth.api.*` still works).
     * The organization ones go through /api/workspaces/*, which enforces the
     * privilege rule (nobody grants more than they hold) and the owner/self
     * protections that better-auth's own checks do not cover.
     */
    disabledPaths: [
      // Link-based email change: the emailOTP flow replaces it.
      "/change-email",
      "/unlink-account",
      "/revoke-sessions",
      "/delete-user",
      // Removing a passkey needs the same confirmation as the other
      // destructive account actions: DELETE /api/account/passkeys/:id.
      "/passkey/delete-passkey",
      "/organization/invite-member",
      "/organization/cancel-invitation",
      "/organization/update-member-role",
      "/organization/remove-member",
      "/organization/create-role",
      "/organization/update-role",
      "/organization/delete-role",
      "/organization/delete",
      // Leaving goes through POST /api/workspaces/leave, which also repairs the
      // active workspace of every session of the person.
      "/organization/leave",
      // Read endpoints the app never calls: the member and invitation lists
      // carry other people's emails, and the workspaces routes already serve
      // what the screens need behind their own permission checks.
      "/organization/get-full-organization",
      "/organization/get-organization",
      "/organization/list-members",
      "/organization/list-invitations",
      "/organization/get-invitation",
      "/organization/list-user-invitations",
      "/organization/get-active-member",
      "/organization/get-active-member-role",
      "/organization/list-roles",
      "/organization/get-role",
      "/organization/has-permission",
      "/organization/check-slug",
      // Teams are not enabled; closing them keeps the surface explicit.
      "/organization/list-teams",
      "/organization/list-team-members",
      "/organization/list-user-teams",
      "/organization/create-team",
      "/organization/update-team",
      "/organization/remove-team",
      "/organization/set-active-team",
      "/organization/add-team-member",
      "/organization/remove-team-member",
      // Admin plugin: every route is closed. /api/admin/* calls the few it
      // needs through `auth.api` behind its own checks (admin only, step-up
      // confirmation, audit), and impersonation, passwords, roles and user
      // creation have no way in at all. `admin` is granted only in SQL.
      "/admin/ban-user",
      "/admin/unban-user",
      "/admin/create-user",
      "/admin/get-user",
      "/admin/has-permission",
      "/admin/impersonate-user",
      "/admin/stop-impersonating",
      "/admin/list-users",
      "/admin/list-user-sessions",
      "/admin/remove-user",
      "/admin/revoke-user-session",
      "/admin/revoke-user-sessions",
      "/admin/set-role",
      "/admin/set-user-password",
      "/admin/update-user",
      // API keys: every route is closed. /api/workspaces/agents/keys calls
      // the few it needs through `auth.api` behind its own checks (a member
      // of the workspace, audit), and MCP verifies keys the same way.
      "/api-key/create",
      "/api-key/get",
      "/api-key/list",
      "/api-key/update",
      "/api-key/delete",
    ],

    /**
     * Account > Sessions lists the person's sessions with better-auth's
     * `/list-sessions`, which rejects a session older than `freshAge` (default
     * 1 day) with 403 SESSION_NOT_FRESH. In this version `freshAge` also gates
     * `/unlink-account` and a password-less `/delete-user` (both in
     * `disabledPaths`) and the passkey plugin's registration routes. Those
     * already need the short-lived add-passkey grant, which takes an emailed
     * code or an existing passkey, so `0` (no freshness check) gives up no
     * real protection.
     */
    session: { freshAge: 0 },

    advanced: {
      /**
       * Session and user in one query (drizzle relational joins) instead of
       * two per authenticated request.
       */
      database: { joins: true },
      /** Follows the public URL, so an https deployment is always Secure. */
      useSecureCookies: new URL(env.BETTER_AUTH_URL).protocol === "https:",
      /** The reverse proxy overwrites these with the client IP. */
      ipAddress: { ipAddressHeaders: ["x-real-ip", "x-forwarded-for"] },
      /**
       * Sending runs after the response so known and unknown emails answer in
       * the same time. Rejections are logged because nothing awaits them.
       */
      backgroundTasks: {
        handler: (promise) => {
          promise.catch((error: unknown) => {
            console.error("[auth] background task failed", error)
          })
        },
      },
    },

    database: drizzleAdapter(getDb(), {
      provider: "pg",
      usePlural: true,
      schema,
    }),

    /** Enforced on every instance; stricter limits below for the sensitive routes. */
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/sign-in/email-otp": { window: 60, max: 5 },
        "/email-otp/send-verification-otp": { window: 60, max: 3 },
        "/email-otp/verify-email": { window: 60, max: 5 },
        "/email-otp/reset-password": { window: 60, max: 5 },
        "/email-otp/check-verification-otp": { window: 60, max: 5 },
        // Email change: a code to the current address (send-verification-otp,
        // limited above), then one to the new address, then the change itself.
        "/email-otp/request-email-change": { window: 60, max: 3 },
        "/email-otp/change-email": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
        // Passkeys: signing in (options, then the signed assertion) and
        // registering one (options, then the attestation).
        "/passkey/generate-authenticate-options": { window: 60, max: 10 },
        "/passkey/verify-authentication": { window: 60, max: 5 },
        "/passkey/generate-register-options": { window: 60, max: 5 },
        "/passkey/verify-registration": { window: 60, max: 5 },
      },
    },

    /**
     * A duplicate sign-up never replaces an existing account, verified or
     * not: replacing an abandoned one would let someone set its password and
     * wait for the owner to confirm a code. The owner claims it instead with
     * "Receber um código por e-mail", which drops any password set before the
     * proof (better-auth's `revokeUnprovenAccountAccess`).
     */
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
    },

    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
    },

    hooks: {
      /**
       * better-auth only checks a new password's length; the composition
       * rule (an uppercase letter and a digit) is enforced here, on the
       * routes that set one.
       */
      before: createAuthMiddleware(async (ctx) => {
        const body: unknown = ctx.body
        const record =
          body && typeof body === "object"
            ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- narrowed to a non-null object just above
              (body as Record<string, unknown>)
            : undefined

        // Photos and logos only change through /api/account/photo and
        // /api/workspaces/logo, never a client-set URL.
        // /sign-in/email-otp creates users too when sign-up is on.
        if (
          ctx.path === "/update-user" ||
          ctx.path === "/sign-up/email" ||
          ctx.path === "/sign-in/email-otp"
        ) {
          assertNotSetByClient(record, "image", "IMAGE_UPLOAD_ONLY")
        }

        // Per-address cap on wrong passwords, ahead of the password check, on
        // top of the per-IP rule: rotating IPs cannot guess at one account.
        if (ctx.path === SIGN_IN_PATH) {
          const email = record?.email
          if (typeof email === "string") await assertSignInAllowed(email)
          return undefined
        }

        const field = NEW_PASSWORD_FIELDS[ctx.path]
        if (field) {
          const value = record?.[field]
          if (typeof value === "string" && !isStrongPassword(value)) {
            throw APIError.from("BAD_REQUEST", {
              code: "PASSWORD_TOO_WEAK",
              message: "Password needs an uppercase letter and a digit",
            })
          }
          return undefined
        }

        if (ctx.path === "/organization/create") {
          validateWorkspaceFields(record)
          validateNewWorkspaceLogo(record?.logo)
          // The slug is plumbing nobody types: it is always generated here, so
          // the client can send any placeholder (the endpoint requires one).
          const name = typeof record?.name === "string" ? record.name : ""
          return {
            context: {
              body: { slug: await assignSlug(ctx.request, name.trim()) },
            },
          }
        }

        if (ctx.path === ACCEPT_INVITATION_PATH) {
          await rememberActiveWorkspace(ctx)
          return undefined
        }

        if (ctx.path === CHANGE_EMAIL_PATH) {
          await rememberCurrentEmail(ctx)
          return undefined
        }

        if (
          ctx.path === PASSKEY_REGISTER_OPTIONS_PATH ||
          ctx.path === PASSKEY_VERIFY_REGISTRATION_PATH
        ) {
          if (ctx.path === PASSKEY_VERIFY_REGISTRATION_PATH) {
            requireValidPasskeyName(record?.name)
          }
          await requirePasskeyGrant(ctx)
          return undefined
        }

        if (ctx.path === PASSKEY_UPDATE_PATH) {
          requireValidPasskeyName(record?.name)
          return undefined
        }

        if (ctx.path === "/organization/update") {
          const data: unknown = record?.data
          const fields =
            data && typeof data === "object"
              ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- narrowed to a non-null object just above
                (data as Record<string, unknown>)
              : undefined
          // The slug is picked by the server when the workspace is created and
          // never edited by the app, so an update cannot set one that skips
          // slugify (workspaces, slashes, upper case).
          if (fields?.slug !== undefined) {
            throw APIError.from("BAD_REQUEST", {
              code: "SLUG_READ_ONLY",
              message: "The slug of a workspace cannot be changed",
            })
          }
          assertNotSetByClient(fields, "logo", "LOGO_UPLOAD_ONLY")
          validateWorkspaceFields(fields)
        }

        return undefined
      }),
      /**
       * Unknown emails always answer INVALID_OTP, so the other code errors
       * (expired, too many attempts) would reveal that an account exists.
       */
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === SIGN_IN_PATH) {
          // Unknown addresses fail the same way and count too.
          const body: unknown = ctx.body
          const email =
            body && typeof body === "object" && "email" in body
              ? body.email
              : undefined
          if (
            typeof email === "string" &&
            isCredentialFailure(ctx.context.returned)
          ) {
            await recordSignInFailure(email)
          }
          return
        }
        if (ctx.path === ACCEPT_INVITATION_PATH) {
          await restoreActiveWorkspace(ctx)
          void announceAuthChange(ctx)
          return
        }
        if (ctx.path === CHANGE_EMAIL_PATH) {
          await notifyOldEmail(ctx)
          void announceAuthChange(ctx)
          return
        }
        if (ctx.path === PASSKEY_VERIFY_REGISTRATION_PATH) {
          await finishPasskeyRegistration(ctx)
          void announceAuthChange(ctx)
          return
        }
        // Creating, renaming or switching workspaces, rejecting, the
        // account's name, password, sessions and passkeys: whatever else a
        // screen shows.
        void announceAuthChange(ctx)
        if (!OTP_ROUTES.has(ctx.path)) return

        const error = ctx.context.returned
        if (!(error instanceof APIError)) return

        const code = (error.body as { code?: string } | undefined)?.code
        if (code === "OTP_EXPIRED" || code === "TOO_MANY_ATTEMPTS") {
          throw APIError.from("BAD_REQUEST", {
            code: "INVALID_OTP",
            message: "Invalid OTP",
          })
        }
      }),
    },

    databaseHooks: {
      // Every better-auth write of a user row, whatever route it came from
      // (defense in depth: the hooks above already refuse client images; our
      // own drizzle writes of an uploaded photo never pass through here).
      user: {
        create: {
          before: async (user) => checkUserFields(user),
          // A new account is on the admin's activity page.
          after: async () => {
            await publishActivity()
          },
        },
        update: { before: async (user) => checkUserFields(user) },
      },
      session: {
        create: {
          /**
           * A new session starts in the user's oldest workspace, so the first
           * request after sign-in already has an active workspace.
           */
          before: async (session) => {
            const current: unknown = session.activeOrganizationId
            if (typeof current === "string" && current) return undefined

            const activeOrganizationId = await findOldestWorkspaceId(
              getDb(),
              session.userId
            )
            if (!activeOrganizationId) return undefined

            return { data: { ...session, activeOrganizationId } }
          },
          // A sign-in is on the admin's activity page.
          after: async () => {
            await publishActivity()
          },
        },
      },
    },

    plugins: [
      /**
       * Agent keys (see `tasks/agent-keys.ts`). A key belongs to the person
       * who made it and is bound to one workspace through its metadata. Only
       * the bearer check over MCP and the workspace routes reach it: its own
       * HTTP routes are all in `disabledPaths`. Keys are stored hashed, shown
       * once, and limited per key (120 calls a minute); the plugin updates
       * `lastRequest` on every call, which is what "last used" shows.
       */
      apiKey({
        defaultPrefix: AGENT_KEY_PREFIX,
        requireName: true,
        minimumNameLength: AGENT_KEY_NAME_MIN,
        maximumNameLength: AGENT_KEY_NAME_MAX,
        enableMetadata: true,
        rateLimit: {
          enabled: true,
          timeWindow: AGENT_KEY_RATE_WINDOW_MS,
          maxRequests: AGENT_KEY_RATE_MAX,
        },
      }),
      /**
       * Bans (with their reason and end date) and the `role` column. A ban
       * deletes every session at once and refuses new ones whatever the way
       * in (password, code, passkey); one with an end date lifts itself on
       * the first sign-in after it. The web maps `BANNED_USER` to its copy.
       */
      admin({
        defaultRole: "user",
        adminRoles: [ADMIN_ROLE],
        bannedUserMessage: "This account is suspended",
      }),
      /**
       * Passkeys sign people in and confirm destructive actions (see
       * `account/passkey-store.ts`). The relying party follows the public
       * URL, and the only accepted origin is that URL's origin. Registration
       * keeps `requireSession` (the default) and, on top, needs a grant from
       * confirming "add-passkey" (see `passkey-hooks.ts`).
       */
      passkey({
        rpID: relyingParty(env.BETTER_AUTH_URL).rpID,
        rpName: "Müller Tracker",
        origin: relyingParty(env.BETTER_AUTH_URL).origin,
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
        registration: { requireSession: true },
      }),
      organization({
        ac,
        /**
         * Only the owner is a distinct position; everyone else is "member",
         * and what a member may do lives in `member_access` (our routes check
         * it). Dynamic access control is off, so no endpoint can create or
         * change roles; the role endpoints stay in `disabledPaths` as well.
         */
        roles: { owner, member: memberRole },
        creatorRole: OWNER_ROLE,
        organizationLimit: WORKSPACE_LIMIT_PER_USER,
        invitationExpiresIn: INVITATION_EXPIRES_IN_DAYS * SECONDS_PER_DAY,
        schema: {
          organization: {
            // The organization model is named `workspace`; `usePlural` makes its table `workspaces`.
            modelName: "workspace",
            additionalFields: {
              /**
               * What the workspace calls its owner; null reads as "Dono".
               * `input: false`: only `PATCH /api/workspaces/owner-label` sets it.
               */
              ownerRoleLabel: {
                type: "string",
                required: false,
                input: false,
              },
              /**
               * The drawn mark. Both are checked on create and update (see
               * `validateWorkspaceFields`) and by the table's check constraints.
               */
              markShape: { type: "string", required: false },
              markPalette: { type: "string", required: false },
            },
          },
          invitation: {
            additionalFields: {
              /**
               * What the person gets on accepting: "basic" or "full" (see
               * `ACCESS_PRESETS`). `input: false` keeps clients from setting
               * it (the invitation routes are closed to browsers anyway); our
               * route passes it through `withInvitationPreset`.
               */
              accessPreset: {
                type: "string",
                required: false,
                defaultValue: "basic",
                input: false,
              },
            },
          },
        },
        /**
         * Runs for the first invite and for every resend (which renews the
         * expiry), so the email always carries the current deadline. A
         * rejection is logged by the background handler above.
         */
        sendInvitationEmail: async ({
          invitation,
          organization: workspace,
          inviter,
        }) => {
          await sendInvitationEmail({
            invitationId: invitation.id,
            email: invitation.email,
            inviterName: inviter.user.name,
            workspaceName: workspace.name,
            preset: presetOrBasic(Reflect.get(invitation, "accessPreset")),
            expiresAt: new Date(invitation.expiresAt),
          })
        },
        organizationHooks: {
          /**
           * A new workspace starts on its drawn mark, never a logo (those go
           * up through the logo routes). A missing half of the mark is filled
           * in from the name, so the same name always draws the same mark.
           */
          beforeCreateOrganization: async ({ organization: draft }) => {
            const fallback = defaultMarkFor(draft.name ?? "")
            const shape: unknown = Reflect.get(draft, "markShape")
            const palette: unknown = Reflect.get(draft, "markPalette")
            return {
              data: {
                ...draft,
                logo: null,
                markShape: isMarkShape(shape) ? shape : fallback.shape,
                markPalette: isMarkPalette(palette)
                  ? palette
                  : fallback.palette,
              },
            }
          },
          afterCreateOrganization: async ({ organization: created, user }) => {
            await publishActivity()
            await recordAuditSafely(async () => ({
              organizationId: created.id,
              actor: { id: user.id, name: user.name },
              action: "workspace.create",
              target: { id: created.id, label: created.name },
              snapshot: {
                after: snapshotOf({
                  id: created.id,
                  name: created.name,
                  slug: created.slug,
                  logo: created.logo,
                  markShape: Reflect.get(created, "markShape"),
                  markPalette: Reflect.get(created, "markPalette"),
                  createdAt: created.createdAt,
                }),
              },
            }))
          },
          /**
           * The audit entry is written here, not in `afterUpdateOrganization`:
           * only this hook sees the incoming fields, and the row is still the
           * old one, so the before/after diff is exact. better-auth writes
           * right after the hooks, so an entry without its change is only
           * possible if that write itself fails.
           */
          beforeUpdateOrganization: async ({
            organization: next,
            user,
            member,
          }) => {
            // `next` is only the incoming fields; the id lives on the member.
            const organizationId = member?.organizationId
            if (!member || !organizationId) throw forbidden()
            // better-auth lets every "member" through (their access is ours to
            // judge), so the workspace update is gated here, on the member's own
            // permissions, before anything is written.
            const context = await resolveMemberContext(
              getDb(),
              organizationId,
              member
            )
            if (!canGrant(context.permissions, { organization: ["update"] })) {
              throw forbidden()
            }
            try {
              const [current] = await getDb()
                .select({
                  id: schema.workspaces.id,
                  name: schema.workspaces.name,
                  slug: schema.workspaces.slug,
                  logo: schema.workspaces.logo,
                  markShape: schema.workspaces.markShape,
                  markPalette: schema.workspaces.markPalette,
                })
                .from(schema.workspaces)
                .where(eq(schema.workspaces.id, organizationId))
                .limit(1)
              if (!current) return

              const sent = {
                ...next,
                markShape: sentMarkShape(next),
                markPalette: sentMarkPalette(next),
              }
              const changes = workspaceUpdateChanges(current, sent)
              if (changes.length === 0) return

              await recordAudit(getDb(), {
                organizationId: current.id,
                actor: { id: user.id, name: user.name },
                action: "workspace.update",
                target: { id: current.id, label: next.name ?? current.name },
                details: { changes },
                // Only what was sent counts; an empty logo means "none".
                snapshot: snapshotDelta(current, {
                  ...current,
                  ...(next.name == null ? {} : { name: next.name }),
                  ...(next.slug == null ? {} : { slug: next.slug }),
                  ...(next.logo === undefined
                    ? {}
                    : { logo: next.logo || null }),
                  ...(sent.markShape === undefined
                    ? {}
                    : { markShape: sent.markShape }),
                  ...(sent.markPalette === undefined
                    ? {}
                    : { markPalette: sent.markPalette }),
                }),
              })
            } catch (error) {
              console.error(
                "[audit] could not record a workspace update",
                error
              )
            }
          },
          /**
           * The invitation's access preset is stored by the invitation route
           * (see `withInvitationPreset`), never taken from a request body.
           */
          beforeCreateInvitation: async () => ({
            data: { accessPreset: invitationPresetInScope() },
          }),
          /**
           * A second membership in the same workspace (an invitation accepted by
           * someone who joined another way meanwhile) is refused; the unique
           * index on members is the backstop for races.
           */
          beforeAcceptInvitation: async ({ invitation, user }) => {
            if (await isMember(getDb(), invitation.organizationId, user.id)) {
              throw APIError.from("BAD_REQUEST", {
                code: "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION",
                message: "You are already a member of this workspace",
              })
            }
          },
          afterAcceptInvitation: async ({
            organization: workspace,
            member,
            invitation,
            user,
          }) => {
            // Whoever accepts gets what the invitation carried. If this write
            // fails the person stays with basic access (the safe side).
            const invited = presetOrBasic(
              Reflect.get(invitation, "accessPreset")
            )
            let preset = invited
            try {
              // Under the member's row lock, like every other access write,
              // so an edit made at the same moment takes turns with this one.
              await getDb().transaction(async (tx) => {
                // The new member's row and the inviter's, in id order like
                // every other member lock, so they cannot deadlock.
                const locked = await tx
                  .select({
                    id: schema.members.id,
                    userId: schema.members.userId,
                    role: schema.members.role,
                  })
                  .from(schema.members)
                  .where(
                    and(
                      eq(schema.members.organizationId, workspace.id),
                      or(
                        eq(schema.members.id, member.id),
                        eq(schema.members.userId, invitation.inviterId)
                      )
                    )
                  )
                  .orderBy(schema.members.id)
                  .for("update")
                // Full access is only handed out by someone who still holds
                // it: an inviter removed or demoted since sending the
                // invitation no longer vouches for it, so it becomes basic.
                if (invited === "full") {
                  const inviter = locked.find(
                    (row) => row.userId === invitation.inviterId
                  )
                  const stillFull =
                    inviter !== undefined &&
                    (hasOwnerRole(inviter.role) ||
                      presetOf(
                        await loadOneMemberAccess(tx, workspace.id, inviter.id)
                      ) === "full")
                  if (!stillFull) preset = "basic"
                }
                await writeMemberAccess(
                  tx,
                  workspace.id,
                  member.id,
                  ACCESS_PRESETS[preset]
                )
              })
            } catch (error) {
              console.error(
                "[workspaces] could not apply the invitation access",
                error
              )
            }
            await recordAuditSafely(async () => ({
              organizationId: workspace.id,
              actor: { id: user.id, name: user.name },
              action: "member.join",
              details: {
                accessPreset: presetOf(ACCESS_PRESETS[preset]),
                email: user.email,
              },
              snapshot: {
                after: snapshotOf({
                  id: member.id,
                  userId: member.userId,
                  role: member.role,
                  createdAt: member.createdAt,
                }),
              },
            }))
          },
          afterRejectInvitation: async ({
            invitation,
            organization: workspace,
            user,
          }) => {
            await recordAuditSafely(async () => ({
              organizationId: workspace.id,
              actor: { id: user.id, name: user.name },
              action: "invitation.reject",
              target: { id: invitation.id, label: invitation.email },
              details: {
                accessPreset: presetOrBasic(
                  Reflect.get(invitation, "accessPreset")
                ),
              },
              // No token or link: only what recreates the invitation.
              snapshot: {
                before: snapshotOf({
                  id: invitation.id,
                  email: invitation.email,
                  accessPreset: presetOrBasic(
                    Reflect.get(invitation, "accessPreset")
                  ),
                  status: invitation.status,
                  expiresAt: invitation.expiresAt,
                  createdAt: invitation.createdAt,
                  inviterId: invitation.inviterId,
                }),
              },
            }))
          },
          /** Leaving or being removed must not leave a dangling active workspace. */
          afterRemoveMember: async ({ organization: workspace, user }) => {
            await repairActiveWorkspace(getDb(), workspace.id, user.id)
          },
        },
      }),
      emailOTP({
        otpLength: OTP_LENGTH,
        expiresIn: OTP_EXPIRES_IN_SECONDS,
        allowedAttempts: 5,
        storeOTP: "hashed",
        /**
         * Routes the core email verification (sign-up, unverified sign-in)
         * through the OTP. The core `sendOnSignUp` already sends it, so the
         * plugin's own sign-up hook stays off: exactly one email per sign-up.
         */
        overrideDefaultEmailVerification: true,
        sendVerificationOnSignUp: false,
        /** Sign-in by code is only for existing accounts. */
        disableSignUp: true,
        /**
         * Both ends prove ownership: a code to the CURRENT address first
         * (`send-verification-otp` type `email-verification`, its code is sent
         * as `otp` to `request-email-change`), then one to the NEW address
         * (`change-email`). Someone holding only a session cannot move the
         * account.
         */
        changeEmail: { enabled: true, verifyCurrentEmail: true },
        /**
         * Every code email passes here (sign-up, sign-in, reset, email
         * change), so the per-address cap lives here; the per-IP rules above
         * cannot stop many IPs from mailing one address.
         */
        sendVerificationOTP: async ({ email, otp, type }) => {
          await sendWithinAddressLimit(email, type, () =>
            sendOtpEmail({ email, otp, type })
          )
        },
      }),
    ],
  })
}

type Auth = ReturnType<typeof createAuth>

let instance: Auth | undefined

/**
 * Created on first use so importing the app needs neither env nor a database
 * (tests import it). The proxy keeps `auth.handler`/`auth.options` working for
 * callers and for the schema CLI.
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- lazy proxy over a type that only exists once env is set
export const auth: Auth = new Proxy({} as Auth, {
  get(_target, prop) {
    instance ??= createAuth()
    return Reflect.get(instance, prop) as unknown
  },
})
