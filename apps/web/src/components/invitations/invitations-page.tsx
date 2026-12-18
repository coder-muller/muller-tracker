import { InvitationsList } from "@/components/invitations/invitations-list"
import { PageContainer } from "@/components/workspaces/page-container"
import { PageHeader } from "@/components/workspaces/page-header"

/**
 * Invitations sent to you, from any workspace; each one expires in 7 days.
 * The same column as the account page, so the two read as one family.
 */
export function InvitationsPage() {
  return (
    <PageContainer className="max-w-2xl gap-10">
      <PageHeader
        title="Convites"
        description="Convites para entrar em um workspace. Eles expiram em 7 dias."
      />
      <InvitationsList />
    </PageContainer>
  )
}
