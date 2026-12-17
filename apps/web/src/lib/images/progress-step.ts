/**
 * The progress a screen reader hears: 0, 25, 50, 75, then 100 (saving).
 * Announcing every percent would drown the person in speech.
 */
export function progressStep(progress: number) {
  if (progress >= 100) return 100
  return Math.max(0, Math.floor(progress / 25) * 25)
}
