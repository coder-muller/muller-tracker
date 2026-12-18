import { GithubSection } from "@/components/account/github-section"
import { DangerSection } from "@/components/account/danger-section"
import { PasskeysSection } from "@/components/account/passkeys-section"
import { PasswordSection } from "@/components/account/password-section"
import { ProfileSection } from "@/components/account/profile-section"
import { SessionsSection } from "@/components/account/sessions-section"
import { PageContainer } from "@/components/workspaces/page-container"
import { PageHeader } from "@/components/workspaces/page-header"
import { useSessionUser } from "@/lib/auth/use-session-user"
import { siteName } from "@/lib/site"

/** "dezembro de 2026": the month is enough to say how long you've been here. */
const MEMBER_SINCE = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
})

/**
 * Your account, Linear-style: one column of groups (profile, security,
 * sessions, danger zone), each a card of rows. No page-level entrance; the
 * motion that means something lives in the dialogs and the session list.
 */
export function AccountPage() {
  const user = useSessionUser()

  return (
    <PageContainer className="max-w-2xl gap-10">
      <PageHeader
        title="Sua conta"
        description={
          user
            ? `No ${siteName} desde ${MEMBER_SINCE.format(new Date(user.createdAt))}.`
            : "Seu perfil, segurança e sessões."
        }
      />
      <div id="perfil" className="scroll-mt-24 empty:hidden">
        <ProfileSection />
      </div>
      <div id="senha" className="scroll-mt-24 empty:hidden">
        <PasswordSection />
      </div>
      <div id="passkeys" className="scroll-mt-24 empty:hidden">
        <PasskeysSection />
      </div>
      <div id="sessoes" className="scroll-mt-24 empty:hidden">
        <SessionsSection />
      </div>
      <div id="github" className="scroll-mt-24 empty:hidden">
        <GithubSection />
      </div>
      <div id="excluir-conta" className="scroll-mt-24 empty:hidden">
        <DangerSection />
      </div>
    </PageContainer>
  )
}
