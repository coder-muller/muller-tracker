import { IconInbox } from "@tabler/icons-react"

import { EmptyState } from "@/components/workspaces/empty-state"
import { PageContainer } from "@/components/workspaces/page-container"

/**
 * Where the app lands: the to-do inbox. Apps and to-dos come next, so for now
 * it is a calm empty state inside the shell.
 */
export function InboxPage() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
      <PageContainer className="max-w-md">
        <EmptyState
          icon={IconInbox}
          title="Nenhum to-do por aqui ainda"
          description="Os apps e os to-dos chegam em breve. Quando chegarem, é aqui que você acompanha tudo."
        />
      </PageContainer>
    </div>
  )
}
