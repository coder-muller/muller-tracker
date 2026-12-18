import { InvitationsPage } from "@/components/invitations/invitations-page"
import { OwnPageFrame } from "@/components/shell/own-page-frame"

/** "Convites": the invitations you received, apart from the workspace's settings. */
export function InvitationsScreen() {
  return (
    <OwnPageFrame>
      <InvitationsPage />
    </OwnPageFrame>
  )
}
