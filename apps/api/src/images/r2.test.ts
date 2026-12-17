import { describe, expect, test } from "bun:test"
import { PutObjectCommand } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import { createR2Client, r2Origin } from "./r2"

describe("R2 client", () => {
  test("signed upload URLs stay on the origin the CSP allows", async () => {
    const client = createR2Client({
      accountId: "acc123",
      accessKeyId: "key",
      secretAccessKey: "secret",
    })
    const url = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: "tracker-images",
        Key: "tmp/users/u1/avatar/x.webp",
        ContentType: "image/webp",
        ContentLength: 10,
      }),
      { expiresIn: 60 }
    )
    expect(new URL(url).origin).toBe(r2Origin("acc123"))
    expect(new URL(url).pathname).toStartWith("/tracker-images/tmp/")
  })
})
