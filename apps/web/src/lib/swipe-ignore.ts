/**
 * Spread on controls inside the phone drawer so pressing or dragging them
 * (selecting text, scrolling a list, a native wheel) never starts the
 * swipe-to-dismiss. Harmless on the desktop sheet.
 */
export const SWIPE_IGNORE = { "data-base-ui-swipe-ignore": "" } as const
