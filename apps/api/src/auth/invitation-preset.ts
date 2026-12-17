import { AsyncLocalStorage } from "node:async_hooks"

import { presetOrBasic, type AccessPresetKey } from "../workspaces/shared"

const current = new AsyncLocalStorage<AccessPresetKey>()

/**
 * Runs `run` with the preset an invitation is created with. The preset is a
 * better-auth field with `input: false`, so a request body can never carry
 * it; the invitation route sets it here and `beforeCreateInvitation` reads it.
 */
export function withInvitationPreset<T>(
  preset: AccessPresetKey,
  run: () => Promise<T>
): Promise<T> {
  return current.run(preset, run)
}

/** The preset for the invitation being created; "basic" outside a route. */
export function invitationPresetInScope(): AccessPresetKey {
  return presetOrBasic(current.getStore())
}
