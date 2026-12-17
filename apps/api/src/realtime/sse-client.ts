/* oxlint-disable eslint/no-await-in-loop -- reading a stream is sequential by nature */
/**
 * Minimal SSE client for the realtime integration suite: fetch plus a stream
 * reader, parsing `event:`/`data:` frames, with awaitable matching.
 */

export type SseFrame = {
  event: string
  /** The `data:` payload parsed as JSON (undefined when it is not JSON). */
  data: unknown
  raw: string
}

export type SseConnection = {
  status: number
  headers: Headers
  /** Every frame received so far (comments and `retry:` lines excluded). */
  frames: SseFrame[]
  /** Comment lines (`: ...`) received so far; the server sends none today. */
  comments: string[]
  /** True once the stream ended or was aborted. */
  isClosed: () => boolean
  /** Resolves when the stream ends (server closed it or `close()`). */
  closed: Promise<void>
  /** Resolves with the first frame matching, from index `from`, or rejects. */
  waitFor: (
    predicate: (frame: SseFrame) => boolean,
    timeoutMs: number,
    from?: number
  ) => Promise<SseFrame>
  /** True when no matching frame shows up for `windowMs`. */
  stays: (
    predicate: (frame: SseFrame) => boolean,
    windowMs: number,
    from?: number
  ) => Promise<boolean>
  /** Resolves true if the stream closes within `timeoutMs`. */
  waitClosed: (timeoutMs: number) => Promise<boolean>
  close: () => void
}

function parseBlock(block: string): { frame?: SseFrame; comment?: string } {
  let event = "message"
  const data: string[] = []
  const comments: string[] = []
  for (const line of block.split("\n")) {
    if (line.startsWith(":")) comments.push(line.slice(1).trim())
    else if (line.startsWith("event:")) event = line.slice(6).trim()
    else if (line.startsWith("data:")) data.push(line.slice(5).trim())
  }
  if (data.length === 0) {
    return comments.length > 0 ? { comment: comments.join("\n") } : {}
  }
  const raw = data.join("\n")
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = undefined
  }
  return { frame: { event, data: parsed, raw } }
}

/** Opens a stream; resolves once the response headers arrive. */
export async function connectSse(
  url: string,
  cookie?: string
): Promise<SseConnection> {
  const controller = new AbortController()
  const response = await fetch(url, {
    headers: {
      accept: "text/event-stream",
      ...(cookie ? { cookie } : {}),
    },
    signal: controller.signal,
  })

  const frames: SseFrame[] = []
  const comments: string[] = []
  const listeners = new Set<() => void>()
  let closedFlag = false
  const { promise: closed, resolve: resolveClosed } =
    Promise.withResolvers<void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }
  const finish = () => {
    if (closedFlag) return
    closedFlag = true
    resolveClosed()
    notify()
  }

  async function pump() {
    if (!response.body) return finish()
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder
          .decode(value, { stream: true })
          .replaceAll("\r\n", "\n")
        let index = buffer.indexOf("\n\n")
        while (index !== -1) {
          const parsed = parseBlock(buffer.slice(0, index))
          buffer = buffer.slice(index + 2)
          if (parsed.frame) frames.push(parsed.frame)
          if (parsed.comment !== undefined) comments.push(parsed.comment)
          notify()
          index = buffer.indexOf("\n\n")
        }
      }
    } catch {
      // Aborted or reset: the stream is over either way.
    }
    finish()
  }

  if (response.status === 200) void pump()
  else {
    // Error bodies are small JSON; drain so the socket is released.
    void response.body?.cancel().catch(() => {})
    finish()
  }

  const find = (
    predicate: (frame: SseFrame) => boolean,
    from: number
  ): SseFrame | undefined => frames.slice(from).find(predicate)

  const waitFor: SseConnection["waitFor"] = (predicate, timeoutMs, from = 0) =>
    new Promise((resolve, reject) => {
      const check = () => {
        const hit = find(predicate, from)
        if (hit) {
          cleanup()
          resolve(hit)
        } else if (closedFlag) {
          cleanup()
          reject(new Error("stream closed before a matching frame arrived"))
        }
      }
      const timer = setTimeout(() => {
        cleanup()
        reject(
          new Error(
            `no matching frame within ${timeoutMs}ms; got ${JSON.stringify(
              frames.slice(from).map((frame) => frame.raw)
            )}`
          )
        )
      }, timeoutMs)
      function cleanup() {
        clearTimeout(timer)
        listeners.delete(check)
      }
      listeners.add(check)
      check()
    })

  const stays: SseConnection["stays"] = (predicate, windowMs, from = 0) =>
    new Promise((resolve) => {
      const check = () => {
        if (find(predicate, from)) {
          cleanup()
          resolve(false)
        }
      }
      const timer = setTimeout(() => {
        cleanup()
        resolve(true)
      }, windowMs)
      function cleanup() {
        clearTimeout(timer)
        listeners.delete(check)
      }
      listeners.add(check)
      check()
    })

  const waitClosed = (timeoutMs: number) =>
    Promise.race([
      closed.then(() => true),
      new Promise<boolean>((resolve) =>
        setTimeout(() => resolve(false), timeoutMs)
      ),
    ])

  return {
    status: response.status,
    headers: response.headers,
    frames,
    comments,
    isClosed: () => closedFlag,
    closed,
    waitFor,
    stays,
    waitClosed,
    close: () => {
      controller.abort()
      finish()
    },
  }
}
