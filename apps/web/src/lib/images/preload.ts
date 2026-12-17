/**
 * Resolves once the image is cached, or after `timeout` whatever happens:
 * a slow or broken image host never keeps the person waiting.
 */
export function preloadImage(url: string, timeout = 1500) {
  return new Promise<void>((resolve) => {
    const image = new Image()
    const timer = window.setTimeout(resolve, timeout)
    const done = () => {
      window.clearTimeout(timer)
      resolve()
    }
    image.addEventListener("load", done)
    image.addEventListener("error", done)
    image.referrerPolicy = "no-referrer"
    image.src = url
  })
}
