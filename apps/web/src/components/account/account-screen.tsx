import { AccountPage } from "@/components/account/account-page"
import { OwnPageFrame } from "@/components/shell/own-page-frame"

/** "Sua conta": yours, apart from the workspace's settings. */
export function AccountScreen() {
  return (
    <OwnPageFrame>
      <AccountPage />
    </OwnPageFrame>
  )
}
