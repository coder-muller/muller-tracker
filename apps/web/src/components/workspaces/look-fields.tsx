import type { ReactNode } from "react"

import {
  lookLogo,
  LookPreview,
  MarkPicker,
  type WorkspaceLook,
} from "@/components/workspaces/mark-picker"
import type { LogoEditor } from "@/components/workspaces/use-logo-editor"

/**
 * A new workspace's identity: the live preview beside the name field, then the
 * picker for its mark. The preview is the same tile every list will show, so
 * what you see here is what the switcher and the invitations draw.
 */
export function LookFields({
  nameField,
  name,
  look,
  onLookChange,
  logoEditor,
  disabled = false,
}: {
  /** The name's text field: the form owns it. */
  nameField: ReactNode
  name: string
  look: WorkspaceLook
  onLookChange: (look: WorkspaceLook) => void
  logoEditor: LogoEditor
  disabled?: boolean
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-4">
        {/* mt-3: the tile's centre meets the input's (label 22px, input 44px). */}
        <LookPreview
          name={name || "Workspace"}
          logo={lookLogo(look, logoEditor.editor)}
          mark={look.mark}
          className="mt-3 shrink-0"
        />
        <div className="min-w-0 flex-1">{nameField}</div>
      </div>
      <MarkPicker
        quiet
        look={look}
        onLookChange={onLookChange}
        name={name}
        logoEditor={logoEditor}
        disabled={disabled}
      />
    </div>
  )
}
