import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import { r2, r2Bucket } from "./r2"

const PRESIGNED_PUT_EXPIRES_IN = 5 * 60
/** Enough for the WebP and JPEG signatures. */
const SIGNATURE_BYTES = 16

function isMissingObject(error: unknown) {
  if (!(error instanceof S3ServiceException)) return false
  return (
    error.name === "NoSuchKey" ||
    error.name === "NotFound" ||
    error.$metadata.httpStatusCode === 404
  )
}

/** Signs type and length, so R2 refuses any other body. */
export function createPresignedPutUrl(input: {
  key: string
  contentType: string
  contentLength: number
}) {
  return getSignedUrl(
    r2(),
    new PutObjectCommand({
      Bucket: r2Bucket(),
      Key: input.key,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
    }),
    { expiresIn: PRESIGNED_PUT_EXPIRES_IN }
  )
}

/** The same signing date for a whole window gives the same URL (cacheable). */
export function createPresignedGetUrl(input: {
  key: string
  signingDate: Date
  expiresIn: number
}) {
  return getSignedUrl(
    r2(),
    new GetObjectCommand({ Bucket: r2Bucket(), Key: input.key }),
    { expiresIn: input.expiresIn, signingDate: input.signingDate }
  )
}

/** Null when the object does not exist. */
export async function headObject(key: string) {
  try {
    const result = await r2().send(
      new HeadObjectCommand({ Bucket: r2Bucket(), Key: key })
    )
    return {
      contentLength: result.ContentLength ?? 0,
      contentType: result.ContentType ?? null,
    }
  } catch (error) {
    if (isMissingObject(error)) return null
    throw error
  }
}

/** The first bytes of the object (ranged GET), for the magic-number check. */
export async function readObjectHead(key: string, length = SIGNATURE_BYTES) {
  const result = await r2().send(
    new GetObjectCommand({
      Bucket: r2Bucket(),
      Key: key,
      Range: `bytes=0-${length - 1}`,
    })
  )
  return (await result.Body?.transformToByteArray()) ?? new Uint8Array()
}

/** The whole object; callers keep it to files they already size-checked. */
export async function readObject(key: string) {
  const result = await r2().send(
    new GetObjectCommand({ Bucket: r2Bucket(), Key: key })
  )
  return (await result.Body?.transformToByteArray()) ?? new Uint8Array()
}

export async function copyObject(
  sourceKey: string,
  destinationKey: string,
  options?: { contentType: string; cacheControl: string }
) {
  await r2().send(
    new CopyObjectCommand({
      Bucket: r2Bucket(),
      CopySource: `${r2Bucket()}/${sourceKey}`,
      Key: destinationKey,
      ...(options && {
        MetadataDirective: "REPLACE",
        ContentType: options.contentType,
        CacheControl: options.cacheControl,
      }),
    })
  )
}

export async function deleteObject(key: string) {
  try {
    await r2().send(new DeleteObjectCommand({ Bucket: r2Bucket(), Key: key }))
  } catch (error) {
    if (isMissingObject(error)) return
    throw error
  }
}

export async function deleteObjectsWithPrefix(prefix: string) {
  let continuationToken: string | undefined
  do {
    // Pages are sequential: each token comes from the previous page.
    // oxlint-disable-next-line eslint/no-await-in-loop
    const page = await r2().send(
      new ListObjectsV2Command({
        Bucket: r2Bucket(),
        Prefix: prefix,
        MaxKeys: 1000,
        ContinuationToken: continuationToken,
      })
    )
    const keys = (page.Contents ?? []).flatMap((object) =>
      object.Key ? [{ Key: object.Key }] : []
    )
    if (keys.length > 0) {
      // oxlint-disable-next-line eslint/no-await-in-loop
      const result = await r2().send(
        new DeleteObjectsCommand({
          Bucket: r2Bucket(),
          Delete: { Objects: keys, Quiet: true },
        })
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
