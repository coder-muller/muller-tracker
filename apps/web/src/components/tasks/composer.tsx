import { useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import {
  IconChevronRight,
  IconEye,
  IconPencil,
  IconPhoto,
  IconX,
} from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerVirtualKeyboardProvider,
} from "@workspace/ui/components/drawer"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { useIsMobile } from "@workspace/ui/hooks/use-mobile"
import { cn } from "@workspace/ui/lib/utils"

import { ProjectLogo } from "@/components/projects/project-logo"
import { PROP_CHIP } from "@/components/tasks/glyphs"
import { Markdown } from "@/components/tasks/markdown"
import { PriorityMenu } from "@/components/tasks/property-menus"
import {
  addPrints,
  closeComposer,
  discardDraft,
  editDraft,
  getDraft,
  isDirty,
  openComposer,
  PRINT_TYPES,
  removePrint,
  restoreDraft,
  takeDraft,
  useComposerOpen,
  useDraft,
} from "@/lib/tasks/composer"
import { useCreateTask } from "@/lib/tasks/mutations"
import { uploadPrints } from "@/lib/tasks/prints"
import { useProjects } from "@/lib/tasks/queries"
import { readTrilhoSearch } from "@/lib/tasks/search"
import { DESCRIPTION_MAX, TITLE_MAX } from "@/lib/tasks/shared"
import { toast } from "@/lib/toast"
import { useActiveWorkspaceId } from "@/lib/workspaces/use-active-workspace-id"

function attach(files: Iterable<File>) {
  const problem = addPrints(files)
  if (problem) toast.error(problem)
}

/**
 * "Nova tarefa": title, a Markdown description (with a preview), prints
 * (paste with ⌘V, drop, or pick), project and priority. ⌘↵ creates. The draft
 * lives outside the dialog: closing never loses it, and a click outside can't
 * close it once there is something in it. On a phone the same body is a
 * full-height drawer.
 *
 * Creating is optimistic: the dialog closes at once, the task appears in the
 * list, and the prints are sent after it exists (their progress shows in the
 * task). If the server refuses, the draft comes back.
 */
export function Composer() {
  const open = useComposerOpen()
  const mobile = useIsMobile()
  const draft = useDraft()
  const dirty = isDirty(draft)
  const projects = useProjects().data
  const body = <ComposerBody mobile={mobile} />

  if (mobile) {
    return (
      <Drawer
        open={open}
        onOpenChange={(next) => (next ? openComposer() : closeComposer())}
        showSwipeHandle
      >
        {/* Full height from the start, so the keyboard never makes it jump: the
            header and footer stay put, the middle scrolls, and the provider
            keeps the focused field (and the footer) above the keys. */}
        <DrawerVirtualKeyboardProvider>
          <DrawerContent className="[--drawer-content-height:calc(100dvh-max(env(safe-area-inset-top),12px)-0.5rem)]! [--drawer-content-max-height:none]!">
            <DrawerTitle className="sr-only">Nova tarefa</DrawerTitle>
            {projects ? body : null}
          </DrawerContent>
        </DrawerVirtualKeyboardProvider>
      </Drawer>
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? openComposer() : closeComposer())}
      disablePointerDismissal={dirty}
    >
      <DialogContent
        showCloseButton={false}
        className="top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[720px]"
      >
        <DialogTitle className="sr-only">Nova tarefa</DialogTitle>
        <DialogDescription className="sr-only">
          Título, descrição em Markdown, prints, projeto e prioridade da tarefa
        </DialogDescription>
        {projects ? body : null}
      </DialogContent>
    </Dialog>
  )
}

function ComposerBody({ mobile }: { mobile: boolean }) {
  const draft = useDraft()
  const projects = useProjects().data ?? []
  const create = useCreateTask()
  const queryClient = useQueryClient()
  const workspaceId = useActiveWorkspaceId()
  const navigate = useNavigate()
  const params = useParams({ strict: false })
  const search = readTrilhoSearch(useSearch({ strict: false }))
  const [preview, setPreview] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const descRef = useRef<HTMLTextAreaElement>(null)
  const dirty = isDirty(draft)

  const project =
    projects.find((item) => item.id === draft.projectId) ?? projects[0]

  async function submit() {
    const title = draft.title.trim()
    if (!title || !project) return
    const taken = takeDraft()
    closeComposer()
    setPreview(false)
    try {
      const { task } = await create.mutateAsync({
        projectId: project.id,
        title,
        description: taken.description.trim(),
        priority: taken.priority,
        imageCount: taken.prints.length,
      })
      // Keep the every-project view if that is where the person was.
      const all = params.key === undefined || search.all
      await navigate({
        to: "/projects/$key/$number",
        params: { key: project.key, number: String(task.number) },
        search: all ? { all: true as const } : {},
      })
      if (taken.prints.length > 0) {
        void uploadPrints(queryClient, workspaceId, task.id, taken.prints, {
          creation: true,
        })
      }
    } catch {
      // The mutation already said why: the draft comes back to be fixed.
      if (!isDirty(getDraft())) {
        restoreDraft({ ...taken, projectId: project.id })
      }
      openComposer()
    }
  }

  return (
    // The handlers listen for what bubbles from the fields inside (⌘↵, a pasted
    // or dropped print): the container itself is not a control.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className={cn(
        "relative flex min-h-0 flex-col max-md:h-full",
        dragging &&
          "after:pointer-events-none after:absolute after:inset-2 after:rounded-xl after:border-2 after:border-dashed after:border-foreground/25 after:bg-foreground/[0.02]"
      )}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          void submit()
        }
      }}
      onPaste={(event) => {
        const files = [...event.clipboardData.files]
        if (files.length > 0) {
          event.preventDefault()
          attach(files)
        }
      }}
      onDragOver={(event) => {
        if (
          [...event.dataTransfer.items].some((item) => item.kind === "file")
        ) {
          event.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        attach(event.dataTransfer.files)
      }}
    >
      <div className="flex items-center gap-1.5 px-4 pt-3.5 text-[13px] text-muted-foreground md:px-5">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Projeto"
            className="-ml-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 font-medium text-foreground outline-none hover:bg-muted data-[popup-open]:bg-muted max-md:h-9"
          >
            {project ? (
              <ProjectLogo project={project} className="size-4 rounded-[4px]" />
            ) : null}
            {project?.name}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            <DropdownMenuRadioGroup
              value={project?.id ?? ""}
              onValueChange={(value) => editDraft({ projectId: String(value) })}
            >
              {projects.map((item) => (
                <DropdownMenuRadioItem
                  key={item.id}
                  value={item.id}
                  className="h-8 gap-2"
                >
                  <ProjectLogo
                    project={item}
                    className="size-4 rounded-[4px]"
                  />
                  {item.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <IconChevronRight className="size-3.5 text-muted-foreground/50" />
        <span>Nova tarefa</span>
      </div>

      <div className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain px-4 pt-2 max-md:flex-1 md:px-5">
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person opened this to type
          autoFocus={!mobile}
          value={draft.title}
          maxLength={TITLE_MAX}
          onChange={(event) => editDraft({ title: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
              event.preventDefault()
              setPreview(false)
              descRef.current?.focus()
            }
          }}
          enterKeyHint="next"
          placeholder="Título da tarefa"
          aria-label="Título"
          autoComplete="off"
          className="h-10 shrink-0 bg-transparent font-display text-xl font-semibold tracking-[-0.01em] outline-none placeholder:text-muted-foreground/50"
        />
        {preview ? (
          <div className="min-h-28 py-1">
            {draft.description.trim() ? (
              <Markdown
                source={draft.description}
                className="text-[15px] leading-[1.65]"
              />
            ) : (
              <p className="text-[15px] text-muted-foreground">
                Nada para pré-visualizar.
              </p>
            )}
          </div>
        ) : (
          <textarea
            ref={descRef}
            value={draft.description}
            maxLength={DESCRIPTION_MAX}
            onChange={(event) => editDraft({ description: event.target.value })}
            placeholder={
              "O que está acontecendo, como reproduzir, o que se espera…\nMarkdown funciona: **negrito**, `código`, listas."
            }
            aria-label="Descrição"
            enterKeyHint="enter"
            className="field-sizing-content min-h-28 resize-none bg-transparent py-1 text-base leading-[1.65] outline-none placeholder:text-muted-foreground/60 max-md:flex-1 md:max-h-[45vh] md:text-[15px]"
          />
        )}
        {draft.prints.length > 0 ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto pt-1 pb-3">
            {draft.prints.map((print) => (
              <div
                key={print.id}
                className="group/thumb relative shrink-0 pt-1.5 pr-1.5"
              >
                <img
                  src={print.url}
                  alt="Print anexado"
                  width={96}
                  height={64}
                  className="h-16 w-24 rounded-lg border object-cover object-top"
                />
                <button
                  type="button"
                  aria-label="Remover print"
                  onClick={() => removePrint(print.id)}
                  className="absolute top-0 right-0 grid size-5 place-items-center rounded-full border bg-background text-muted-foreground shadow-xs hover:text-foreground md:opacity-0 md:group-hover/thumb:opacity-100 md:focus-visible:opacity-100"
                >
                  <IconX className="size-3" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={PRINT_TYPES.join(",")}
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files) attach(event.target.files)
          event.target.value = ""
        }}
      />

      <footer className="flex shrink-0 items-center gap-1 border-t bg-popover px-3 pt-2.5 pb-[calc(max(env(safe-area-inset-bottom),10px)+var(--drawer-keyboard-inset,0px))] md:px-4 md:pb-2.5">
        <PriorityMenu
          priority={draft.priority}
          onChange={(priority) => editDraft({ priority })}
          compactLabel
        />
        <button
          type="button"
          className={PROP_CHIP}
          onClick={() => fileRef.current?.click()}
          aria-label="Anexar print"
        >
          <IconPhoto className="size-4" />
          <span className="max-sm:hidden">Print</span>
        </button>
        <button
          type="button"
          aria-pressed={preview}
          className={cn(PROP_CHIP, preview && "bg-muted text-foreground")}
          onClick={() => setPreview((on) => !on)}
          aria-label={preview ? "Editar" : "Visualizar"}
        >
          {preview ? (
            <IconPencil className="size-4" />
          ) : (
            <IconEye className="size-4" />
          )}
          <span className="max-sm:hidden">
            {preview ? "Editar" : "Visualizar"}
          </span>
        </button>
        <span className="ml-auto flex items-center gap-3">
          {dirty ? (
            <button
              type="button"
              onClick={discardDraft}
              className="text-xs text-muted-foreground hover:text-foreground max-sm:hidden"
            >
              Descartar rascunho
            </button>
          ) : null}
          <Button
            onClick={() => void submit()}
            disabled={!draft.title.trim() || !project}
            className={cn("gap-2", mobile && "h-11 px-5")}
          >
            Criar tarefa
            <span className="text-[11px] opacity-60 max-md:hidden">⌘↵</span>
          </Button>
        </span>
      </footer>
    </div>
  )
}
