import { createSign } from "node:crypto"

const b64 = (value: string | Buffer) => Buffer.from(value).toString("base64url")

/**
 * The app's own token (RS256, 10 minutes at most) that asks GitHub for an
 * installation token. `node:crypto` reads the PKCS#1 PEM GitHub hands out,
 * which WebCrypto cannot import.
 */
export function createAppJwt(
  input: { issuer: string; privateKey: string },
  now = Date.now()
): string {
  const seconds = Math.floor(now / 1000)
  const unsigned = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(
    JSON.stringify({
      // A minute back covers clock drift against GitHub.
      iat: seconds - 60,
      exp: seconds + 9 * 60,
      iss: input.issuer,
    })
  )}`
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(input.privateKey)
  return `${unsigned}.${b64(signature)}`
}
