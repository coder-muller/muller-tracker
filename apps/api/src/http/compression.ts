import { brotliCompress, constants, gzip, zstdCompress } from "node:zlib"

/**
 * Response body encodings, best first when the client accepts several.
 *
 * Measured on a real 1.4 MB events body (ms per MB / output): zstd 5 2.5 /
 * 6.7%, brotli 5 4.7 / 6.2%, gzip 6 5.0 / 11.3%. zstd is only sent to clients
 * that list it in Accept-Encoding. The async zlib forms run on the thread
 * pool, so 20 concurrent compressions overlap instead of blocking the loop.
 */
export type Encoding = "zstd" | "br" | "gzip"

export const JSON_ENCODINGS: Encoding[] = ["zstd", "br", "gzip"]

export function compress(
  encoding: Encoding,
  raw: Uint8Array
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const done = (error: Error | null, out: Buffer) =>
      error ? reject(error) : resolve(out)
    if (encoding === "zstd") {
      zstdCompress(
        raw,
        {
          params: {
            [constants.ZSTD_c_compressionLevel]: 5,
            [constants.ZSTD_c_checksumFlag]: 1,
          },
        },
        done
      )
    } else if (encoding === "br") {
      brotliCompress(
        raw,
        {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: 5,
            [constants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
          },
        },
        done
      )
    } else {
      gzip(raw, { level: 6 }, done)
    }
  })
}
