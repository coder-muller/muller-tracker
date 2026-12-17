import { describe, expect, test } from "bun:test"
import { createElement, Suspense, type ComponentType } from "react"
import { renderToString } from "react-dom/server"

import { markFirstScreenReady } from "@/lib/idle"
import { lazyComponent } from "@/lib/lazy-component"

type Props = { open?: boolean }
const Hello: ComponentType<Props> = () => createElement("p", null, "hello")

const html = (part: { Component: ComponentType<Props> }, props: Props = {}) =>
  renderToString(
    createElement(
      Suspense,
      { fallback: null },
      createElement(part.Component, props)
    )
  ).replaceAll(/<!--.*?-->/g, "")

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

// The "first screen ready" flag is module state that cannot be reset: the
// tests that need it unset come first.
describe("lazyComponent before the first screen is ready", () => {
  test("renders nothing until it is asked for", async () => {
    const part = lazyComponent(() => Promise.resolve(Hello))
    expect(html(part)).toBe("")
  })

  test("preload() on intent makes it wanted, and it renders once loaded", async () => {
    const part = lazyComponent(() => Promise.resolve(Hello))
    const seen: number[] = []
    const stop = part.store.subscribe(() => seen.push(part.store.getSnapshot()))

    part.preload()
    // Wanted at once (a re-render), then again when the code arrives.
    expect(seen.length).toBe(1)
    await flush()
    expect(seen.length).toBe(2)
    expect(new Set(seen).size).toBe(2)
    expect(html(part)).toContain("hello")

    stop()
    part.preload()
    expect(seen.length).toBe(2)
  })

  test("an unloaded instance does not render on first-screen readiness alone until it fires", async () => {
    const part = lazyComponent(() => Promise.resolve(Hello))
    const before = part.store.getSnapshot()
    let calls = 0
    const stop = part.store.subscribe(() => (calls += 1))
    markFirstScreenReady()
    expect(calls).toBe(1)
    expect(part.store.getSnapshot()).not.toBe(before)
    stop()
  })
})

describe("lazyComponent", () => {
  test("renders a preloaded component synchronously, without Suspense", async () => {
    const part = lazyComponent(() => Promise.resolve(Hello))
    part.preload()
    await flush()
    expect(renderToString(createElement(part.Component, {}))).toContain("hello")
  })

  test("a rejected load is tried again by the next preload()", async () => {
    let attempts = 0
    const part = lazyComponent<Props>(() => {
      attempts += 1
      return attempts === 1
        ? Promise.reject(new Error("chunk 404"))
        : Promise.resolve(Hello)
    })
    part.preload()
    await flush()
    expect(attempts).toBe(1)

    let calls = 0
    const stop = part.store.subscribe(() => (calls += 1))
    part.preload()
    // Asked again: instances re-render to retry.
    expect(calls).toBeGreaterThan(0)
    await flush()
    expect(attempts).toBe(2)
    expect(html(part)).toContain("hello")
    stop()
  })

  test("a rejection does not stick to later renders of an open instance", async () => {
    let attempts = 0
    const part = lazyComponent<Props>(() => {
      attempts += 1
      return attempts === 1
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(Hello)
    })
    // The first render starts the failing load through `lazy`.
    html(part, { open: true })
    await flush()
    expect(attempts).toBe(1)
    // A later render uses a fresh `lazy`, which loads again.
    html(part, { open: true })
    await flush()
    expect(attempts).toBe(2)
    expect(html(part, { open: true })).toContain("hello")
  })
})
