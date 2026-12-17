import { useState, type FormEvent } from "react"
import {
  IconExternalLink,
  IconGitPullRequest,
  IconPencil,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { cn } from "@workspace/ui/lib/utils"

import { PROP_CHIP } from "@/components/tasks/glyphs"
import { normalizePrUrl, prNumber } from "@/lib/tasks/format"

/**
 * The task's PR: a link when there is one, and a way to paste or replace it
 * (the agent links it too). An empty field removes the link.
 */
export function PrChip({
  url,
  onSave,
  disabled,
}: {
  url: string | null
  onSave: (url: string | null) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState("")
  const [error, setError] = useState<string | null>(null)

  function submit(event: FormEvent) {
    event.preventDefault()
    const next = value.trim()
    if (next === "") {
      setOpen(false)
      if (url !== null) onSave(null)
      return
    }
    const canonical = normalizePrUrl(next)
    if (!canonical) {
      setError(
        "Cole o link de um PR do GitHub, como github.com/org/repo/pull/12."
      )
      return
    }
    setOpen(false)
    if (canonical !== url) onSave(canonical)
  }

  const number = url ? prNumber(url) : null

  return (
    <span className="flex items-center">
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer noopener"
          className={cn(PROP_CHIP, "pr-1.5")}
        >
          <IconGitPullRequest className="size-3.5" />
          {number ? `PR #${number}` : "Pull request"}
          <IconExternalLink className="size-3 opacity-60" />
        </a>
      ) : null}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) {
            setValue(url ?? "")
            setError(null)
          }
        }}
      >
        <PopoverTrigger
          disabled={disabled}
          aria-label={url ? "Trocar o link do PR" : "Vincular um PR"}
          className={cn(PROP_CHIP, url && "-ml-1 px-1.5")}
        >
          {url ? (
            <IconPencil className="size-3.5" />
          ) : (
            <>
              <IconGitPullRequest className="size-3.5" />
              Vincular PR
            </>
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(22rem,calc(100vw-2rem))] gap-3"
        >
          <form onSubmit={submit} className="flex flex-col gap-3">
            <label htmlFor="pr-url" className="text-[13px] font-medium">
              Link do PR
            </label>
            <Input
              id="pr-url"
              value={value}
              onChange={(event) => {
                setValue(event.target.value)
                setError(null)
              }}
              placeholder="https://github.com/org/repo/pull/12"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "pr-url-error" : undefined}
              className="text-base md:text-[13px]"
            />
            {error ? (
              <p id="pr-url-error" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" size="sm">
                {value.trim() === "" && url ? "Remover" : "Salvar"}
              </Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
    </span>
  )
}
