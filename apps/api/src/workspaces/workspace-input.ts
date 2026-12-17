import { APIError } from "better-auth/api"

import { isMarkPalette, isMarkShape } from "./shared"

const WORKSPACE_NAME_MAX = 60
/**
 * Checks the user-editable fields of a workspace on create/update. Only fields
 * that are present are checked, so partial updates pass.
 */
export function validateWorkspaceFields(
  fields: Record<string, unknown> | undefined
) {
  const name = fields?.name
  if (name !== undefined) {
    const trimmed = typeof name === "string" ? name.trim() : ""
    if (trimmed.length === 0 || trimmed.length > WORKSPACE_NAME_MAX) {
      throw APIError.from("BAD_REQUEST", {
        code: "INVALID_WORKSPACE_NAME",
        message: `The name needs 1 to ${WORKSPACE_NAME_MAX} characters`,
      })
    }
  }
  validateWorkspaceMark(fields)
}

/** A mark field that is present must be one of the known keys. */
function validateMarkField(
  fields: Record<string, unknown> | undefined,
  field: "markShape" | "markPalette",
  known: (value: unknown) => boolean
) {
  const value = fields?.[field]
  if (value !== undefined && !known(value)) {
    throw APIError.from("BAD_REQUEST", {
      code: "INVALID_MARK",
      message: `Unknown ${field}`,
    })
  }
}

/**
 * Checks the shape and palette of a workspace's mark. Only what is present is
 * checked; a request without them keeps the stored (or default) mark.
 */
function validateWorkspaceMark(fields: Record<string, unknown> | undefined) {
  validateMarkField(fields, "markShape", isMarkShape)
  validateMarkField(fields, "markPalette", isMarkPalette)
}

/**
 * A new workspace starts without a logo: pictures go through
 * /api/workspaces/logo once the workspace exists, and until then the mark is
 * what shows.
 */
export function validateNewWorkspaceLogo(logo: unknown) {
  if (logo === undefined || logo === null || logo === "") return
  throw APIError.from("BAD_REQUEST", {
    code: "LOGO_UPLOAD_ONLY",
    message: "Use the upload routes to set the logo",
  })
}

/** Photos and logos only change through the upload routes. */
export function assertNotSetByClient(
  fields: Record<string, unknown> | undefined,
  field: string,
  code: string
) {
  if (fields && field in fields) {
    throw APIError.from("BAD_REQUEST", {
      code,
      message: `Use the upload routes to change the ${field}`,
    })
  }
}
