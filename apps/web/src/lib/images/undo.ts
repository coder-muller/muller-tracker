/** Which image is being changed. */
export type ImageSlotKind = "photo" | "logo"

/**
 * How to put the previous image back after a change (the "Desfazer" of the
 * toast). `none` means it cannot be restored (an old pasted address), so the
 * toast carries no action.
 */
export type UndoTarget =
  | { type: "upload"; key: string }
  | { type: "remove" }
  | { type: "none" }

/**
 * Picks the way back from what the image was and what the server returned.
 * The server keeps the replaced upload for about a day under `previousKey`;
 * no image at all is undone by removing again.
 */
export function resolveUndo(
  previousValue: string | null,
  previousKey: string | null
): UndoTarget {
  if (previousKey) return { type: "upload", key: previousKey }

  if (previousValue === null) return { type: "remove" }
  return { type: "none" }
}

/**
 * Whether an undo may still run: the field must still hold what the change
 * produced. Otherwise a newer change happened and the old "Desfazer" would
 * revert it.
 */
export function canStillUndo(current: string | null, produced: string | null) {
  return current === produced
}
