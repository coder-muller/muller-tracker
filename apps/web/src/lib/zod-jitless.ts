/**
 * Zod probes `new Function("")` to see whether eval is allowed. A strict CSP
 * reports that probe as a violation even though the throw is caught, so tell
 * Zod to skip it (and its JIT parsers). Zod reads this global when it is first
 * evaluated: import this module before anything that imports Zod.
 */
const KEY = "__zod_globalConfig"
const existing: unknown = Reflect.get(globalThis, KEY)

Reflect.set(globalThis, KEY, {
  ...(typeof existing === "object" && existing !== null ? existing : {}),
  jitless: true,
})
