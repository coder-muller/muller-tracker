import { IconBrandGithub } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { SettingsGroup, SettingsRow } from "@/components/settings/settings-rows"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import { startConnect } from "@/lib/github/api"
import { useAccountGithub, useDisconnectGithub } from "@/lib/github/queries"
import { useGithubFlow } from "@/lib/github/use-flow"

/**
 * "GitHub" in your account: the account a merge goes out under. It is yours
 * and follows you across workspaces; disconnecting only stops merging from
 * the Tracker.
 */
export function GithubSection() {
  const query = useAccountGithub()
  const connect = useGithubFlow(startConnect)
  const disconnect = useDisconnectGithub()
  const state = query.data

  // Nothing to connect to until the platform has created its GitHub App.
  if (state && !state.appConfigured) return null

  return (
    <SettingsGroup heading="GitHub">
      {!state ? (
        query.isError ? (
          <SettingsRow
            label="Não foi possível carregar o GitHub"
            description="Tente de novo em instantes."
          >
            <Button
              variant="outline"
              className="max-sm:h-11"
              onClick={() => void query.refetch()}
            >
              Tentar de novo
            </Button>
          </SettingsRow>
        ) : (
          <SettingsRow>
            <Skeleton className="h-10 w-full" />
          </SettingsRow>
        )
      ) : state.connection ? (
        <SettingsRow
          label={
            <span className="inline-flex items-center gap-2.5">
              <MemberAvatar
                name={state.connection.login}
                image={state.connection.avatarUrl}
                size="sm"
              />
              Conectado como {state.connection.login}
            </span>
          }
          description="Os merges feitos pelo Tracker saem em seu nome, com as suas permissões no repositório."
        >
          <Button
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate()}
          >
            {disconnect.isPending ? <Spinner aria-hidden /> : null}
            Desconectar
          </Button>
        </SettingsRow>
      ) : (
        <SettingsRow
          label="Conectar sua conta do GitHub"
          description="Para fazer merge dos PRs pelo Tracker, o merge precisa sair em seu nome. Você conecta uma vez."
        >
          <Button
            className="max-sm:h-11 max-sm:flex-1"
            disabled={connect.pending}
            onClick={() => void connect.go()}
          >
            {connect.pending ? (
              <Spinner aria-hidden />
            ) : (
              <IconBrandGithub aria-hidden />
            )}
            Conectar GitHub
          </Button>
        </SettingsRow>
      )}
    </SettingsGroup>
  )
}
