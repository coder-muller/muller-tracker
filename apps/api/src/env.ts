import { z } from "zod"

/** Prisma-style `?schema=` is not a libpq option and breaks postgres.js. */
function normalizeDatabaseUrl(url: string) {
  const parsed = new URL(url)
  parsed.searchParams.delete("schema")
  return parsed.toString()
}

export const envSchema = z.object({
  NODE_ENV: z.string().optional(),
  DATABASE_URL: z.url().transform(normalizeDatabaseUrl),
})

export type Env = z.infer<typeof envSchema>

/** Empty values (`KEY=` in an env file) mean unset. */
function readProcessEnv() {
  const source = process.env
  return {
    NODE_ENV: source.NODE_ENV || undefined,
    DATABASE_URL: source.DATABASE_URL,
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
