import { useState } from "react"
import { IconBrandGithub, IconExternalLink } from "@tabler/icons-react"
import { MERGE_METHODS, type MergeMethod } from "api/github-shared"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { SettingsGroup, SettingsRow } from "@/components/settings/settings-rows"
import { startInstall } from "@/lib/github/api"
import {
  useSetMergeMethod,
  useUnlinkInstallation,
  useWorkspaceGithub,
} from "@/lib/github/queries"
import { methodLabel } from "@/lib/github/review"
import { useGithubFlow } from "@/lib/github/use-flow"

const METHOD_HELP: Record<MergeMethod, string> = {
  merge: "Todos os commits entram, com um commit de merge.",
  squash: "Um commit só, com o título do PR.",
  rebase: "Os commits entram em linha, sem commit de merge.",
}

const METHOD_ITEMS = MERGE_METHODS.map((method) => ({
  value: method,
  label: methodLabel(method),
}))

/**
 * "GitHub" in the workspace's settings: whether the platform's app exists,
 * where it is installed for this workspace, and the merge method a task's
 * merge uses unless the person picks another. Changing it needs the right to
 * edit the workspace; everyone else reads it.
 */
export function GithubSection() {
  const query = useWorkspaceGithub()
  const install = useGithubFlow(startInstall)
  const setMethod = useSetMergeMethod()
  const unlink = useUnlinkInstallation()
  const [unlinking, setUnlinking] = useState(false)
  const github = query.data

  if (!github) {
    return (
      <SettingsGroup heading="GitHub">
        {query.isError ? (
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
        )}
      </SettingsGroup>
    )
  }

  const { installation } = github

  return (
    <SettingsGroup heading="GitHub">
      {!github.appConfigured ? (
        <SettingsRow
          label="O GitHub ainda não está ligado"
          description="Para fazer merge dos PRs pelo Tracker, quem administra a plataforma precisa criar o app do GitHub primeiro. Depois você instala aqui."
        />
      ) : installation ? (
        <>
          <SettingsRow
            label={
              <span className="inline-flex items-center gap-2">
                <IconBrandGithub aria-hidden className="size-4" />
                Instalado em {installation.accountLogin}
              </span>
            }
            description={
              installation.repositorySelection === "all"
                ? "O app enxerga todos os repositórios."
                : "O app enxerga só os repositórios que você escolheu."
            }
          >
            <Button
              variant="outline"
              className="max-sm:h-11 max-sm:flex-1"
              nativeButton={false}
              render={
                <a
                  href={installation.manageUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Gerenciar no GitHub
                  <IconExternalLink
                    aria-hidden
                    className="size-3.5 opacity-60"
                  />
                </a>
              }
            />
            {github.canManage ? (
              <Button
                variant="ghost"
                className="max-sm:h-11 max-sm:flex-1"
                onClick={() => setUnlinking(true)}
              >
                Desvincular
              </Button>
            ) : null}
          </SettingsRow>
          <SettingsRow
            label="Método de merge"
            description={
              github.canManage
                ? "Usado ao fazer merge de uma tarefa. Quem faz o merge pode escolher outro, só naquela vez."
                : `${METHOD_HELP[github.mergeMethod]} Só quem edita o workspace muda isso.`
            }
          >
            {github.canManage ? (
              <Select
                value={github.mergeMethod}
                onValueChange={(next) => {
                  const method = MERGE_METHODS.find((item) => item === next)
                  if (method && method !== github.mergeMethod) {
                    setMethod.mutate(method)
                  }
                }}
                items={METHOD_ITEMS}
              >
                <SelectTrigger
                  aria-label="Método de merge"
                  className="w-full max-md:h-11 max-md:text-base sm:w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {METHOD_ITEMS.map((item) => (
                    <SelectItem
                      key={item.value}
                      value={item.value}
                      className="max-md:min-h-11"
                    >
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-sm font-medium">
                {methodLabel(github.mergeMethod)}
              </span>
            )}
          </SettingsRow>
        </>
      ) : (
        <SettingsRow
          label="Instalar o app no GitHub"
          description={
            github.canManage
              ? "Escolha a conta e os repositórios que o Tracker pode ler. Com isso as tarefas mostram os checks do PR e fazem o merge."
              : "Só quem edita o workspace pode instalar o app."
          }
        >
          {github.canManage ? (
            <Button
              className="max-sm:h-11 max-sm:flex-1"
              disabled={install.pending}
              onClick={() => void install.go()}
            >
              {install.pending ? (
                <Spinner aria-hidden />
              ) : (
                <IconBrandGithub aria-hidden />
              )}
              Instalar no GitHub
            </Button>
          ) : null}
        </SettingsRow>
      )}

      <AlertDialog open={unlinking} onOpenChange={setUnlinking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Desvincular o GitHub deste workspace?
            </AlertDialogTitle>
            <AlertDialogDescription>
              As tarefas deixam de mostrar o estado e os checks dos PRs, e o
              merge pelo Tracker para de funcionar. O app continua instalado no
              GitHub: remova por lá se quiser.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel size="lg" className="h-11 rounded-lg sm:h-10">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              size="lg"
              className="h-11 rounded-lg sm:h-10"
              onClick={() => unlink.mutate()}
            >
              Desvincular
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsGroup>
  )
}
