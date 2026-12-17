import { S3Client } from "@aws-sdk/client-s3"

import { getEnv } from "../env"

let client: S3Client | undefined

/**
 * Path-style URLs (`<account>.r2…/<bucket>/<key>`), so signed URLs keep the
 * exact origin the CSP `connect-src` allows; the default virtual-host style
 * would put the bucket in the host and every browser upload would be blocked.
 */
export function createR2Client(credentials: {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
}) {
  return new S3Client({
    region: "auto",
    endpoint: r2Origin(credentials.accountId),
    forcePathStyle: true,
    credentials: {
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  })
}

/** Created on first use so importing this module never reads env. */
export function r2() {
  const env = getEnv()
  client ??= createR2Client({
    accountId: env.R2_ACCOUNT_ID,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  })
  return client
}

export function r2Bucket() {
  return getEnv().R2_BUCKET
}

/** Where the browser PUTs uploads (the CSP `connect-src` needs it). */
export function r2Origin(accountId: string) {
  return `https://${accountId}.r2.cloudflarestorage.com`
}
