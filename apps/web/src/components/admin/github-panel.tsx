import { useState, type FormEvent } from "react"
import { IconBrandGithub, IconExternalLink } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Spinner } from "@workspace/ui/components/spinner"

import { SettingsGroup, SettingsRow } from "@/components/settings/settings-rows"
import { apiErrorMessage } from "@/lib/api"
import { startManifest } from "@/lib/github/api"
import { useAdminGithub } from "@/lib/github/queries"
import { toast } from "@/lib/toast"

/** GitHub's manifest flow wants a real form POST: a hidden form, submitted once. */
function postManifest(action: string, manifest: Record<string, unknown>) {
  const form = document.createElement("form")
  form.method = "post"
  form.action = action
  const field = document.createElement("input")
  field.type = "hidden"
  field.name = "manifest"
  field.value = JSON.stringify(manifest)
  form.append(field)
  document.body.append(form)
  form.submit()
}

/**
 * The platform's GitHub App, in /admin. One app serves every workspace: the
 * admin creates it here (GitHub asks to confirm), and each workspace then
 * installs it on its own repositories.
 */
export function GithubPanel() {
  const query = useAdminGithub()
  const [org, setOrg] = useState("")
  const [pending, setPending] = useState(false)
  const app = query.data?.app

  async function create(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    try {
      const start = await startManifest(org.trim())
      postManifest(start.action, start.manifest)
    } catch (error) {
      setPending(false)
      toast.error(
        apiErrorMessage(
          error,
          "Não foi possível abrir o GitHub. Tente de novo."
        )
      )
    }
  }

  return (
    <div className="max-w-2xl">
      <SettingsGroup heading="GitHub App">
        {!query.data ? (
          query.isError ? (
            <SettingsRow
              label="Não foi possível carregar o GitHub App"
              description="Tente de novo em instantes."
            >
              <Button variant="outline" onClick={() => void query.refetch()}>
                Tentar de novo
              </Button>
            </SettingsRow>
          ) : (
            <SettingsRow>
              <Skeleton className="h-10 w-full" />
            </SettingsRow>
          )
        ) : app ? (
          <>
            <SettingsRow
              label={
                <span className="inline-flex items-center gap-2">
                  <IconBrandGithub aria-hidden className="size-4" />
                  {app.slug}
                </span>
              }
              description={`Criado em nome de ${app.ownerLogin}. Cada workspace instala o app nos seus repositórios.`}
            >
              <Button
                variant="outline"
                className="max-sm:h-11 max-sm:flex-1"
                nativeButton={false}
                render={
                  <a
                    href={app.htmlUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Abrir no GitHub
                    <IconExternalLink
                      aria-hidden
                      className="size-3.5 opacity-60"
                    />
                  </a>
                }
              />
            </SettingsRow>
            <SettingsRow
              label="Configurações do app"
              description="Permissões, chaves e a lista de quem instalou ficam no GitHub."
            >
              <Button
                variant="ghost"
                className="max-sm:h-11 max-sm:flex-1"
                nativeButton={false}
                render={
                  <a
                    href={app.settingsUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Abrir configurações
                    <IconExternalLink
                      aria-hidden
                      className="size-3.5 opacity-60"
                    />
                  </a>
                }
              />
            </SettingsRow>
          </>
        ) : (
          <form onSubmit={(event) => void create(event)}>
            <SettingsRow
              label="Criar o app do GitHub"
              description="O Tracker usa um app do GitHub para ler PRs e checks e fazer o merge em nome de quem aprova. O GitHub pede para você confirmar a criação."
              className="max-sm:pb-3"
            />
            <SettingsRow
              label="Organização"
              description="Deixe em branco para criar na sua conta do GitHub."
            >
              <Input
                value={org}
                onChange={(event) => setOrg(event.target.value)}
                aria-label="Organização no GitHub"
                placeholder="minha-org"
                autoCapitalize="off"
                autoComplete="off"
                spellCheck={false}
                className="w-full max-md:h-11 max-md:text-base sm:w-52"
              />
              <Button type="submit" disabled={pending} className="max-sm:h-11">
                {pending ? (
                  <Spinner aria-hidden />
                ) : (
                  <IconBrandGithub aria-hidden />
                )}
                Criar no GitHub
              </Button>
            </SettingsRow>
          </form>
        )}
      </SettingsGroup>
    </div>
  )
}
