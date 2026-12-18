import { createVerify, generateKeyPairSync } from "node:crypto"
import { describe, expect, test } from "bun:test"

import { createAppJwt } from "./jwt"

describe("app JWT", () => {
  test("is an RS256 token GitHub's public key verifies, valid for under 10 minutes", () => {
    // GitHub hands out PKCS#1 PEMs.
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs1", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    })
    const now = 1_700_000_000_000
    const jwt = createAppJwt({ issuer: "Iv1.abc", privateKey }, now)
    const [header, payload, signature] = jwt.split(".")
    expect(
      JSON.parse(Buffer.from(header ?? "", "base64url").toString())
    ).toEqual({ alg: "RS256", typ: "JWT" })
    const claims: { iat: number; exp: number; iss: string } = JSON.parse(
      Buffer.from(payload ?? "", "base64url").toString()
    )
    expect(claims.iss).toBe("Iv1.abc")
    expect(claims.exp - now / 1000).toBeLessThan(10 * 60)
    expect(claims.iat).toBeLessThan(now / 1000)
    expect(
      createVerify("RSA-SHA256")
        .update(`${header}.${payload}`)
        .verify(publicKey, Buffer.from(signature ?? "", "base64url"))
    ).toBe(true)
  })
})
