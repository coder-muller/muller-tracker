import { useMemo, useState, type ComponentType, type ReactNode } from "react"
import {
  IconArrowsExchange,
  IconCrown,
  IconSearch,
  IconUsers,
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
  DrawerDescription,
  DrawerTitle,
} from "@workspace/ui/components/drawer"
import { Input } from "@workspace/ui/components/input"
import { useIsMobile } from "@workspace/ui/hooks/use-mobile"

import {
  AnimatedHeight,
  StepTransition,
  type StepDirection,
} from "@/components/auth/step-transition"
import { SWIPE_IGNORE } from "@/lib/swipe-ignore"
import { ConfirmWithCodeDialog } from "@/components/workspaces/confirm-with-code-dialog"
import { MemberAvatar } from "@/components/workspaces/member-avatar"
import { useTransferOwnership } from "@/lib/workspaces/member-mutations"
import type { WorkspaceMember } from "@/lib/workspaces/types"
import { toast } from "@/lib/toast"

type Step = "member" | "intro" | "after"

/** What happens to the previous owner: keeps full access, or leaves. */
type TransferAfter = "full" | "leave"

export type TransferChoice = { member: WorkspaceMember; after: TransferAfter }

type TextProps = { className?: string; children: ReactNode }

type Parts = {
  Title: ComponentType<TextProps>
  Description: ComponentType<TextProps>
}

const MODAL_PARTS: Parts = {
  Title: (props) => <DialogTitle {...props} />,
  Description: (props) => <DialogDescription {...props} />,
}
const SHEET_PARTS: Parts = {
  Title: (props) => <DrawerTitle {...props} />,
  Description: (props) => <DrawerDescription {...props} />,
}

const ROW =
  "relative flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors duration-150 ease-out-strong has-checked:border-foreground/40 has-checked:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-60 hover:bg-muted/60 motion-reduce:transition-none"

const CHOICE =
  "group flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg border bg-card px-3.5 py-2.5 text-left transition-[background-color,border-color,scale] duration-150 ease-out-strong select-none [-webkit-tap-highlight-color:transparent] hover:bg-muted active:scale-[0.99] has-checked:border-foreground/40 has-checked:bg-muted/60 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 motion-reduce:transition-none"

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name
}

function MemberChoice({
  members,
  value,
  onChange,
}: {
  members: WorkspaceMember[]
  value: string
  onChange: (memberId: string) => void
}) {
  const [query, setQuery] = useState("")

  // The chosen member stays on screen (pinned first) when the search filters
  // them out, so the choice never disappears while it still counts.
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR")
    if (!needle) return members

    const matches = members.filter((member) =>
      `${member.name} ${member.email}`
        .toLocaleLowerCase("pt-BR")
        .includes(needle)
    )
    const pinned = members.find((member) => member.id === value)
    return pinned && !matches.includes(pinned) ? [pinned, ...matches] : matches
  }, [members, query, value])

  return (
    <div className="grid gap-3">
      <div className="relative">
        <IconSearch
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          aria-label="Buscar membro"
          placeholder="Buscar por nome ou e-mail"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter in the search must not submit the step.
            if (event.key === "Enter") event.preventDefault()
          }}
          className="h-11 rounded-lg pl-9 max-md:text-base"
        />
      </div>
      <div
        role="radiogroup"
        aria-label="Quem assume o workspace"
        {...SWIPE_IGNORE}
        className="-mx-1 grid max-h-64 gap-1.5 overflow-y-auto overscroll-contain px-1 py-1"
      >
        {visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhum membro encontrado.
          </p>
        ) : (
          visible.map((member) => (
            <label
              key={member.id}
              htmlFor={`transfer-member-${member.id}`}
              className={ROW}
            >
              <input
                id={`transfer-member-${member.id}`}
                type="radio"
                name="transfer-member"
                value={member.id}
                checked={value === member.id}
                onChange={() => onChange(member.id)}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className="flex size-4 shrink-0 items-center justify-center rounded-full border border-input bg-background transition-colors duration-150 ease-out-strong peer-checked:border-primary peer-checked:bg-primary after:size-1.5 after:scale-50 after:rounded-full after:bg-primary-foreground after:opacity-0 after:transition-[opacity,scale] after:duration-150 after:ease-out-strong peer-checked:after:scale-100 peer-checked:after:opacity-100 motion-reduce:transition-none motion-reduce:after:transition-none"
              />
              <MemberAvatar name={member.name} image={member.image} />
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium">
                  {member.name}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {member.email}
                </span>
              </span>
            </label>
          ))
        )}
      </div>
    </div>
  )
}

function Point({
  icon: Icon,
  children,
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>
  children: ReactNode
}) {
  return (
    <li className="flex items-start gap-3 text-sm text-pretty">
      <span
        aria-hidden
        className="mt-px flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 pt-1 [overflow-wrap:anywhere]">{children}</span>
    </li>
  )
}

function AfterChoice({
  name,
  value,
  onChange,
}: {
  name: string
  value: TransferAfter
  onChange: (next: TransferAfter) => void
}) {
  const options: { value: TransferAfter; label: string; hint: string }[] = [
    {
      value: "full",
      label: "Continuar com acesso total",
      hint: `Você fica no workspace com todas as permissões. ${name} pode ajustar depois.`,
    },
    {
      value: "leave",
      label: "Sair do workspace",
      hint: "Você perde o acesso ao workspace.",
    },
  ]

  return (
    <div
      role="radiogroup"
      aria-label="Depois da transferência"
      className="flex flex-col gap-2"
    >
      {options.map((option) => (
        // oxlint-disable-next-line jsx-a11y/label-has-associated-control
        <label key={option.value} className={CHOICE}>
          <input
            type="radio"
            name="transfer-after"
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="peer sr-only"
          />
          <span
            aria-hidden
            className="grid size-4 shrink-0 place-items-center rounded-full border border-input transition-colors duration-150 ease-out-strong peer-checked:border-foreground"
          >
            <span className="size-2 scale-50 rounded-full bg-foreground opacity-0 transition-[scale,opacity] duration-150 ease-out-strong group-has-checked:scale-100 group-has-checked:opacity-100 motion-reduce:scale-100" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium">{option.label}</span>
            <span className="text-xs text-pretty [overflow-wrap:anywhere] text-muted-foreground">
              {option.hint}
            </span>
          </span>
        </label>
      ))}
    </div>
  )
}

function TransferBody({
  parts,
  members,
  ownerLabel,
  workspaceName,
  initialMemberId,
  onClose,
  onContinue,
}: {
  parts: Parts
  members: WorkspaceMember[]
  ownerLabel: string
  workspaceName: string
  initialMemberId: string | null
  onClose: () => void
  onContinue: (choice: TransferChoice) => void
}) {
  const { Title, Description } = parts
  const owner = ownerLabel.toLocaleLowerCase("pt-BR")
  const startStep: Step = initialMemberId ? "intro" : "member"

  const [step, setStep] = useState<Step>(startStep)
  const [direction, setDirection] = useState<StepDirection>(1)
  const [memberId, setMemberId] = useState(initialMemberId ?? "")
  const [after, setAfter] = useState<TransferAfter>("full")

  const member = members.find((item) => item.id === memberId) ?? null
  const name = member ? firstName(member.name) : ""

  function go(next: Step, dir: StepDirection) {
    setDirection(dir)
    setStep(next)
  }

  function back() {
    if (step === startStep) onClose()
    else go(step === "after" ? "intro" : "member", -1)
  }

  const copy: Record<Step, { title: ReactNode; description: ReactNode }> = {
    member: {
      title: "Quem assume o workspace?",
      description: (
        <>
          Escolha um membro de{" "}
          <strong className="font-medium [overflow-wrap:anywhere]">
            {workspaceName}
          </strong>
          .
        </>
      ),
    },
    intro: {
      title: (
        <>
          Tornar <span className="[overflow-wrap:anywhere]">{name}</span>{" "}
          {owner} do workspace?
        </>
      ),
      description: "Veja o que muda antes de seguir.",
    },
    after: {
      title: "E você?",
      description:
        "Escolha o que acontece com a sua participação no workspace.",
    },
  }

  return (
    <form
      noValidate
      className="grid gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        if (!member) return
        if (step === "member") go("intro", 1)
        else if (step === "intro") go("after", 1)
        else onContinue({ member, after })
      }}
    >
      <AnimatedHeight>
        <StepTransition stepKey={step} direction={direction}>
          <div className="grid gap-5">
            <div className="flex flex-col gap-2 pr-8 text-left">
              <Title className="text-base leading-snug font-medium text-balance">
                {copy[step].title}
              </Title>
              <Description className="text-left text-sm text-pretty text-muted-foreground">
                {copy[step].description}
              </Description>
            </div>

            {step === "member" ? (
              <MemberChoice
                members={members}
                value={memberId}
                onChange={setMemberId}
              />
            ) : step === "intro" ? (
              <ul className="grid gap-3">
                <Point icon={IconCrown}>
                  {name} passa a ter tudo e pode excluir o workspace.
                </Point>
                <Point icon={IconArrowsExchange}>
                  Você deixa de ser {owner}.
                </Point>
                <Point icon={IconUsers}>
                  Só pode haver um {owner} por vez.
                </Point>
              </ul>
            ) : (
              <AfterChoice name={name} value={after} onChange={setAfter} />
            )}
          </div>
        </StepTransition>
      </AnimatedHeight>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-11 rounded-lg sm:h-10"
          onClick={back}
        >
          {step === startStep ? "Cancelar" : "Voltar"}
        </Button>
        <Button
          type="submit"
          size="lg"
          className="h-11 rounded-lg sm:h-10"
          disabled={!member}
        >
          Continuar
        </Button>
      </div>
    </form>
  )
}

export type TransferFlowProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceName: string
  /** The owner position's (renamable) label. */
  ownerLabel: string
  /** Everyone but me (the owner). */
  members: WorkspaceMember[]
  /** Starts at "what changes" with this member; null starts with the picker. */
  initialMemberId: string | null
  /** Where focus lands when the flow closes (the opener may be gone). */
  finalFocus?: () => HTMLElement | null
}

/**
 * The ownership transfer, shared by the member panel and Workspace settings:
 * who (only when not already chosen), what changes, what happens to me, then
 * the confirmation with a passkey or the e-mailed code. A dialog on a
 * desktop, a bottom drawer on a phone, chosen when it opens so a rotation
 * cannot swap the container mid-flow.
 */
export function TransferFlow({
  open,
  onOpenChange,
  workspaceName,
  ownerLabel,
  members,
  initialMemberId,
  finalFocus,
}: TransferFlowProps) {
  const focus = finalFocus ? { finalFocus } : {}
  const mobile = useIsMobile()
  const transfer = useTransferOwnership()
  const [drawer, setDrawer] = useState(mobile)
  const [wasOpen, setWasOpen] = useState(open)
  const [choice, setChoice] = useState<TransferChoice | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setDrawer(mobile)
  }

  const leaves = choice?.after === "leave"
  const owner = ownerLabel.toLocaleLowerCase("pt-BR")

  const body = (
    <TransferBody
      parts={drawer ? SHEET_PARTS : MODAL_PARTS}
      members={members}
      ownerLabel={ownerLabel}
      workspaceName={workspaceName}
      initialMemberId={initialMemberId}
      onClose={() => onOpenChange(false)}
      onContinue={(next) => {
        setChoice(next)
        onOpenChange(false)
        setConfirmOpen(true)
      }}
    />
  )

  const steps: ReactNode = drawer ? (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent {...focus}>
        <div className="px-4 pt-5 pb-[max(env(safe-area-inset-bottom),1rem)]">
          {body}
        </div>
      </DrawerContent>
    </Drawer>
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" {...focus}>
        {body}
      </DialogContent>
    </Dialog>
  )

  return (
    <>
      {steps}

      {choice ? (
        <ConfirmWithCodeDialog
          {...focus}
          open={confirmOpen}
          onOpenChange={(next) => {
            setConfirmOpen(next)
            // Unmounts the dialog, so the next transfer starts from scratch.
            if (!next) setChoice(null)
          }}
          action="transfer-ownership"
          title={`Transferir ${workspaceName} para ${choice.member.name}?`}
          description={
            leaves
              ? `Você sai do workspace assim que a transferência for concluída e perde o acesso a ele. Só quem assumir como ${owner} pode desfazer isso.`
              : `Você continua no workspace com acesso total, mas deixa de ser ${owner}. Só quem assumir como ${owner} pode desfazer isso.`
          }
          confirmLabel="Transferir workspace"
          onConfirm={async ({ proof }) => {
            const result = await transfer.mutateAsync({
              memberId: choice.member.id,
              after: { type: choice.after },
              ...proof,
            })
            toast.success(
              result.left
                ? `${choice.member.name} agora é ${owner} do workspace. Você saiu do workspace.`
                : `${choice.member.name} agora é ${owner} do workspace.`
            )
          }}
        >
          <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2.5">
            <MemberAvatar
              name={choice.member.name}
              image={choice.member.image}
            />
            <span className="grid min-w-0">
              <span className="truncate text-sm font-medium">
                {choice.member.name}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {choice.member.email}
              </span>
            </span>
          </div>
        </ConfirmWithCodeDialog>
      ) : null}
    </>
  )
}
