import { InvitationsList } from "@/components/settings/invitations/invitations-list"
import { PageContainer } from "@/components/workspaces/page-container"
import { PageHeader } from "@/components/workspaces/page-header"

/** Invitations sent to you, from any workspace; each one expires in 7 days. */
export function InvitationsPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Convites"
        description="Convites para entrar em um workspace. Eles expiram em 7 dias."
      />
      <InvitationsList />
    </PageContainer>
  )
}
