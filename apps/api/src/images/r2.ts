/**
 * The bucket the images were in before Müller Upload, until all of them are
 * copied. Without the `R2_*` variables there is no such bucket, and nothing in
 * it. This file goes away with it.
 */
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  S3Client,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import { getEnv } from "../env"

const LINK_SECONDS = 24 * 60 * 60
const WAIT_MS = 8_000

type OldBucket = { client: S3Client; bucket: string }

let old: OldBucket | null | undefined

export function oldBucket() {
  if (old !== undefined) return old
  const env = getEnv()
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } =
    env
  old =
    R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET
      ? {
          bucket: R2_BUCKET,
          client: new S3Client({
            region: "auto",
            endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
            forcePathStyle: true,
            credentials: {
              accessKeyId: R2_ACCESS_KEY_ID,
              secretAccessKey: R2_SECRET_ACCESS_KEY,
            },
            requestChecksumCalculation: "WHEN_REQUIRED",
            responseChecksumValidation: "WHEN_REQUIRED",
          }),
        }
      : null
  return old
}

const limit = () => ({ abortSignal: AbortSignal.timeout(WAIT_MS) })

/** Null when it is not there. */
export async function readOldObject(key: string) {
  const from = oldBucket()
  if (!from) return null
  try {
    const { Body, ContentType } = await from.client.send(
      new GetObjectCommand({ Bucket: from.bucket, Key: key }),
      limit()
    )
    const bytes = await Body?.transformToByteArray()
    return bytes ? { bytes, contentType: ContentType } : null
  } catch (error) {
    // Only this one: a bucket that does not exist is a 404 too.
    if (error instanceof NoSuchKey) return null
    throw error
  }
}

/** An address that opens it, whether it is there or not. */
export async function linkOldObject(key: string) {
  const from = oldBucket()
  if (!from) return null
  return getSignedUrl(
    from.client,
    new GetObjectCommand({ Bucket: from.bucket, Key: key }),
    { expiresIn: LINK_SECONDS }
  )
}

export async function deleteOldObjects(prefix: string) {
  const from = oldBucket()
  if (!from) return
  let continuationToken: string | undefined
  do {
    // Pages are sequential: each token comes from the previous page.
    // oxlint-disable-next-line eslint/no-await-in-loop
    const page = await from.client.send(
      new ListObjectsV2Command({
        Bucket: from.bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      }),
      limit()
    )
    const keys = (page.Contents ?? []).flatMap((object) =>
      object.Key ? [{ Key: object.Key }] : []
    )
    if (keys.length > 0) {
      // oxlint-disable-next-line eslint/no-await-in-loop
      const result = await from.client.send(
        new DeleteObjectsCommand({
          Bucket: from.bucket,
          Delete: { Objects: keys, Quiet: true },
        }),
        limit()
      )
      // A batch can fail per key while the request succeeds.
      if (result.Errors?.length) {
        throw new Error(
          `R2 kept ${result.Errors.length} object(s) under ${prefix}: ${result.Errors[0]?.Code ?? "unknown"}`
        )
      }
    }
    continuationToken = page.IsTruncated
      ? page.NextContinuationToken
      : undefined
  } while (continuationToken)
}
