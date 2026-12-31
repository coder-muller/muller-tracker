import { z } from "zod"

/** Prisma-style `?schema=` is not a libpq option and breaks postgres.js. */
function normalizeDatabaseUrl(url: string) {
  const parsed = new URL(url)
  parsed.searchParams.delete("schema")
  return parsed.toString()
}

/**
 * Only these environments may print emails (codes included) to the log or
 * serve over plain http. Anything else, including an unset NODE_ENV, is
 * treated as production-like, so a forgotten variable fails closed.
 */
function isLocalEnvironment(nodeEnv: string | undefined) {
  return nodeEnv === "development" || nodeEnv === "test"
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"])

export const envSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    DATABASE_URL: z.url().transform(normalizeDatabaseUrl),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    RESEND_API_KEY: z.string().min(1).optional(),
    /**
     * Where emails go: `resend` sends them, `console` prints them (codes and
     * links included) to the API log. `console` is only allowed when NODE_ENV
     * is development or test, where it is also the default without a key; in
     * any other environment the default is `resend`, which needs a key.
     */
    EMAIL_DELIVERY: z.enum(["console", "resend"]).optional(),
    EMAIL_FROM: z.string().min(1).default("Müller Tracker <tracker@muller.sh>"),
    /** Müller Upload: a private bucket for photos, logos and task screenshots. */
    MULLER_UPLOAD_KEY: z.string().min(1),
    MULLER_UPLOAD_URL: z.url().default("https://upload.muller.sh"),
    /** Where the images were before, until all of them are copied. */
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    R2_BUCKET: z.string().min(1).optional(),
  })
  .transform(({ EMAIL_DELIVERY, ...env }) => ({
    ...env,
    EMAIL_DELIVERY:
      EMAIL_DELIVERY ??
      (env.RESEND_API_KEY || !isLocalEnvironment(env.NODE_ENV)
        ? "resend"
        : "console"),
  }))
  .superRefine((env, ctx) => {
    const local = isLocalEnvironment(env.NODE_ENV)

    if (env.EMAIL_DELIVERY === "resend" && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "EMAIL_DELIVERY=resend needs RESEND_API_KEY",
      })
    }
    // Printing codes to a shared log would hand out account access.
    if (env.EMAIL_DELIVERY === "console" && !local) {
      ctx.addIssue({
        code: "custom",
        path: ["EMAIL_DELIVERY"],
        message:
          "EMAIL_DELIVERY=console is only allowed with NODE_ENV=development or test",
      })
    }
    // Even in development, a reachable host must not get codes in the log.
    if (
      env.EMAIL_DELIVERY === "console" &&
      !LOCAL_HOSTNAMES.has(new URL(env.BETTER_AUTH_URL).hostname)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_URL"],
        message:
          "EMAIL_DELIVERY=console needs BETTER_AUTH_URL on localhost, 127.0.0.1 or ::1",
      })
    }
    // Secure cookies and email links must not travel over plain http.
    if (!local && new URL(env.BETTER_AUTH_URL).protocol !== "https:") {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_URL"],
        message:
          "BETTER_AUTH_URL must be https unless NODE_ENV is development or test",
      })
    }
  })

export type Env = z.infer<typeof envSchema>

/** Empty values (`KEY=` in an env file) mean unset. */
function readProcessEnv() {
  const source = process.env
  return {
    NODE_ENV: source.NODE_ENV || undefined,
    DATABASE_URL: source.DATABASE_URL,
    BETTER_AUTH_SECRET: source.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: source.BETTER_AUTH_URL,
    RESEND_API_KEY: source.RESEND_API_KEY || undefined,
    EMAIL_DELIVERY: source.EMAIL_DELIVERY || undefined,
    EMAIL_FROM: source.EMAIL_FROM || undefined,
    MULLER_UPLOAD_KEY: source.MULLER_UPLOAD_KEY,
    MULLER_UPLOAD_URL: source.MULLER_UPLOAD_URL || undefined,
    R2_ACCOUNT_ID: source.R2_ACCOUNT_ID || undefined,
    R2_ACCESS_KEY_ID: source.R2_ACCESS_KEY_ID || undefined,
    R2_SECRET_ACCESS_KEY: source.R2_SECRET_ACCESS_KEY || undefined,
    R2_BUCKET: source.R2_BUCKET || undefined,
  }
}

let cached: Env | undefined

/**
 * Parsed on first call, so importing the app (tests, build) never requires
 * the variables to exist.
 */
export function getEnv(): Env {
  cached ??= envSchema.parse(readProcessEnv())
  return cached
}
