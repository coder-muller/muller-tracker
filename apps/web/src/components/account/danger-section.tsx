import { useState } from "react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Spinner } from "@workspace/ui/components/spinner"

import { SettingsSection } from "@/components/workspaces/settings-section"
import { ConfirmWithCodeDialog } from "@/components/workspaces/confirm-with-code-dialog"
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo"
import { useDeleteAccount } from "@/lib/account/mutations"
import { useOwnedWorkspaces } from "@/lib/account/queries"
import { useSessionUser } from "@/lib/auth/use-session-user"
import type {
  AccountDeletionStep,
  OwnedWorkspace,
} from "@/lib/workspaces/types"

const DELETE = "delete"
const TRANSFER = "transfer:"

/** The plan is `workspaceId -> "delete" | "transfer:<memberId>"`. */
type Choices = Record<string, string | undefined>

function choiceFor(workspace: OwnedWorkspace, choices: Choices) {
  // Nobody to hand it to: deleting is the only way out.
  if (workspace.candidates.length === 0) return DELETE
  return choices[workspace.id]
}

function toPlan(
  workspaces: OwnedWorkspace[],
  choices: Choices
): AccountDeletionStep[] {
  return workspaces.flatMap((workspace): AccountDeletionStep[] => {
    const choice = choiceFor(workspace, choices)
    if (choice === DELETE)
      return [{ workspaceId: workspace.id, action: "delete" }]
    if (choice?.startsWith(TRANSFER)) {
      return [
        {
          workspaceId: workspace.id,
          action: "transfer",
          memberId: choice.slice(TRANSFER.length),
        },
      ]
    }
    return []
  })
}

/** What the person agreed to when they pressed "Continuar". */
type Snapshot = { plan: AccountDeletionStep[]; workspaces: OwnedWorkspace[] }

/** Drops transfers to someone who is no longer a candidate (or a workspace I no longer own). */
function validChoices(workspaces: OwnedWorkspace[], choices: Choices): Choices {
  const kept: Choices = {}
  for (const workspace of workspaces) {
    const choice = choices[workspace.id]
    if (choice === undefined) continue
    if (choice === DELETE) {
      kept[workspace.id] = choice
    } else if (
      choice.startsWith(TRANSFER) &&
      workspace.candidates.some(
        (candidate) => candidate.memberId === choice.slice(TRANSFER.length)
      )
    ) {
      kept[workspace.id] = choice
    }
  }
  return kept
}

/** Whether the agreed plan still matches what the server would accept. */
function planIsCurrent(
  workspaces: OwnedWorkspace[],
  plan: AccountDeletionStep[]
) {
  if (plan.length !== workspaces.length) return false

  return plan.every((step) => {
    const workspace = workspaces.find((item) => item.id === step.workspaceId)
    if (!workspace) return false
    return step.action === "delete"
      ? true
      : workspace.candidates.some(
          (candidate) => candidate.memberId === step.memberId
        )
  })
}

const CHANGED_NOTICE =
  "Seus workspaces mudaram enquanto você decidia. Revise o que fazer com cada um."

type Stage = "closed" | "plan" | "confirm"

export function DangerSection() {
  const user = useSessionUser()
  const owned = useOwnedWorkspaces()
  const deleteAccount = useDeleteAccount()
  const [stage, setStage] = useState<Stage>("closed")
  const [choices, setChoices] = useState<Choices>({})
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const workspaces = owned.data ?? []
  const plan = toPlan(workspaces, choices)

  // The owned workspaces and their members are live data. If a chosen candidate
  // left, or a workspace appeared or went away, the choice is reset and the person
  // is sent back to the plan: a transfer must never quietly become a deletion.
  // (Adjusting state while rendering keeps this out of an effect.)
  if (owned.data && stage !== "closed") {
    const cleaned = validChoices(owned.data, choices)
    const choicesChanged =
      Object.keys(choices).length !== Object.keys(cleaned).length ||
      Object.keys(cleaned).some((id) => cleaned[id] !== choices[id])
    const planChanged =
      stage === "confirm" &&
      snapshot !== null &&
      !planIsCurrent(owned.data, snapshot.plan)

    if (choicesChanged || planChanged) {
      setChoices(cleaned)
      setNotice(CHANGED_NOTICE)
      if (planChanged) {
        setSnapshot(null)
        setStage("plan")
      }
    }
  }

  function start() {
    setNotice(null)
    if (workspaces.length > 0) {
      setStage("plan")
    } else {
      setSnapshot({ plan: [], workspaces: [] })
      setStage("confirm")
    }
  }

  function cancelPlan() {
    setChoices({})
    setNotice(null)
    setSnapshot(null)
    setStage("closed")
  }

  function continueToConfirm() {
    // Frozen here: what the code dialog lists and what is sent are this.
    setSnapshot({ plan: toPlan(workspaces, choices), workspaces })
    setNotice(null)
    setStage("confirm")
  }

  const blocked = owned.isPending || owned.isError

  return (
    <SettingsSection
      tone="danger"
      heading="Zona de perigo"
      title="Excluir conta"
      description="Apaga seu perfil e seu acesso a todos os workspaces. Para os workspaces que são seus, você escolhe transferir ou excluir."
      note={
        owned.isError ? (
          <span role="alert">
            Não foi possível verificar seus workspaces.{" "}
            <button
              type="button"
              className="rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => void owned.refetch()}
            >
              Tentar de novo
            </button>
          </span>
        ) : null
      }
      footer={
        <Button
          type="button"
          variant="destructive"
          size="lg"
          className="h-11 rounded-lg sm:h-8 sm:px-3"
          disabled={blocked}
          onClick={start}
        >
          {owned.isPending ? <Spinner role="presentation" aria-hidden /> : null}
          Excluir conta
        </Button>
      }
    >
      <PlanDialog
        open={stage === "plan"}
        onOpenChange={(open) => {
          if (open) setStage("plan")
          else cancelPlan()
        }}
        workspaces={workspaces}
        choices={choices}
        notice={notice}
        setChoice={(workspaceId, value) => {
          setNotice(null)
          setChoices((current) => ({ ...current, [workspaceId]: value }))
        }}
        complete={plan.length === workspaces.length}
        onContinue={continueToConfirm}
      />

      {stage === "confirm" && snapshot ? (
        <ConfirmWithCodeDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setSnapshot(null)
              setStage("closed")
            }
          }}
          action="delete-account"
          title="Excluir sua conta?"
          description="Sua conta e seus dados serão apagados para sempre. Digite seu e-mail para receber o código de confirmação."
          confirmLabel="Excluir conta"
          confirmName={
            user
              ? {
                  expected: user.email,
                  label: "Digite seu e-mail para confirmar",
                }
              : undefined
          }
          onConfirm={({ proof }) =>
            deleteAccount.mutateAsync({ plan: snapshot.plan, ...proof })
          }
        >
          <Outcomes snapshot={snapshot} />
        </ConfirmWithCodeDialog>
      ) : null}
    </SettingsSection>
  )
}

/** What will happen to each workspace, as agreed in the plan. */
function Outcomes({ snapshot }: { snapshot: Snapshot }) {
  if (snapshot.workspaces.length === 0) return null

  return (
    <ul
      aria-label="O que acontece com seus workspaces"
      className="flex flex-col divide-y rounded-lg border"
    >
      {snapshot.workspaces.map((workspace) => {
        const step = snapshot.plan.find(
          (item) => item.workspaceId === workspace.id
        )
        const receiver =
          step?.action === "transfer"
            ? workspace.candidates.find(
                (candidate) => candidate.memberId === step.memberId
              )
            : undefined

        return (
          <li key={workspace.id} className="flex items-center gap-3 p-3">
            <WorkspaceLogo
              name={workspace.name}
              logo={workspace.logo}
              mark={workspace.mark}
              size="sm"
            />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {workspace.name}
            </span>
            <span
              className={
                receiver
                  ? "shrink-0 text-xs text-muted-foreground"
                  : "shrink-0 text-xs font-medium text-destructive"
              }
            >
              {receiver ? `Transferido para ${receiver.name}` : "Será excluído"}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function PlanDialog({
  open,
  onOpenChange,
  workspaces,
  choices,
  notice,
  setChoice,
  complete,
  onContinue,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaces: OwnedWorkspace[]
  choices: Choices
  notice: string | null
  setChoice: (workspaceId: string, value: string) => void
  complete: boolean
  onContinue: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">
            O que fazer com seus workspaces?
          </DialogTitle>
          <DialogDescription className="text-pretty">
            {workspaces.length === 1
              ? "Este workspace é seu"
              : "Estes workspaces são seus"}
            . Transfira para outro membro ou exclua junto com a conta.
          </DialogDescription>
        </DialogHeader>

        {notice ? (
          <p role="alert" className="text-sm text-pretty text-destructive">
            {notice}
          </p>
        ) : null}

        <ul className="flex flex-col divide-y rounded-lg border">
          {workspaces.map((workspace) => (
            <PlanRow
              key={workspace.id}
              workspace={workspace}
              choice={choiceFor(workspace, choices)}
              onChange={(value) => setChoice(workspace.id, value)}
            />
          ))}
        </ul>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-11 rounded-lg sm:h-8 sm:px-3"
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            size="lg"
            className="h-11 rounded-lg sm:h-8 sm:px-3"
            disabled={!complete}
            onClick={onContinue}
          >
            Continuar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PlanRow({
  workspace,
  choice,
  onChange,
}: {
  workspace: OwnedWorkspace
  choice: string | undefined
  onChange: (value: string) => void
}) {
  const items = [
    ...workspace.candidates.map((candidate) => ({
      value: `${TRANSFER}${candidate.memberId}`,
      label: `Transferir para ${candidate.name}`,
    })),
    { value: DELETE, label: "Excluir workspace" },
  ]
  const onlyDelete = workspace.candidates.length === 0
  const members = `${workspace.memberCount} ${workspace.memberCount === 1 ? "membro" : "membros"}`

  return (
    <li className="flex flex-col gap-3 p-3 sm:p-4">
      <div className="flex items-center gap-3">
        <WorkspaceLogo
          name={workspace.name}
          logo={workspace.logo}
          mark={workspace.mark}
          size="md"
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{workspace.name}</span>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {members}
          </span>
        </div>
        {choice ? (
          <Badge
            key={choice === DELETE ? "delete" : "transfer"}
            variant={choice === DELETE ? "destructive" : "secondary"}
            className="animate-message-in"
          >
            {choice === DELETE ? "Será excluído" : "Será transferido"}
          </Badge>
        ) : null}
      </div>
      {onlyDelete ? (
        <p className="text-xs text-pretty text-muted-foreground">
          Não há outros membros para assumir este workspace, então ele será
          excluído.
        </p>
      ) : (
        <Select
          value={choice ?? null}
          onValueChange={(next) => {
            if (next !== null) onChange(next)
          }}
          items={items}
        >
          <SelectTrigger
            aria-label={`O que fazer com ${workspace.name}`}
            className="w-full max-md:h-11 max-md:text-base"
          >
            <SelectValue placeholder="Escolha o que fazer" />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            {items.map((item) => (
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
      )}
    </li>
  )
}
