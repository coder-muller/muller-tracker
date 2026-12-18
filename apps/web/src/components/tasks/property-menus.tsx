import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { cn } from "@workspace/ui/lib/utils"

import { PriorityIcon, PROP_CHIP, StatusIcon } from "@/components/tasks/glyphs"
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  TASK_PRIORITIES,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/tasks/shared"

/** Any status can be set by hand; agents only follow the flow. */
export const STATUS_MENU: readonly TaskStatus[] = [
  "todo",
  "doing",
  "review",
  "approved",
  "done",
]

export function isStatus(value: unknown): value is TaskStatus {
  return STATUS_MENU.some((status) => status === value)
}

export function isPriority(value: unknown): value is TaskPriority {
  return TASK_PRIORITIES.some((priority) => priority === value)
}

/** The status chip; `S` opens it (the parent holds `open`). */
export function StatusMenu({
  status,
  open,
  onOpenChange,
  onChange,
  disabled,
}: {
  status: TaskStatus
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (status: TaskStatus) => void
  disabled?: boolean
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        disabled={disabled}
        className={cn(PROP_CHIP, "text-foreground")}
      >
        <StatusIcon status={status} />
        {STATUS_LABEL[status]}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuRadioGroup
          value={status}
          onValueChange={(value) => {
            if (isStatus(value)) onChange(value)
          }}
        >
          {STATUS_MENU.map((item) => (
            <DropdownMenuRadioItem
              key={item}
              value={item}
              className="h-8 gap-2.5"
            >
              <StatusIcon status={item} />
              {STATUS_LABEL[item]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function PriorityMenu({
  priority,
  onChange,
  disabled,
  compactLabel = false,
  label = "Prioridade",
}: {
  priority: TaskPriority
  onChange: (priority: TaskPriority) => void
  disabled?: boolean
  /** In the composer's footer the label folds away on a phone. */
  compactLabel?: boolean
  label?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={label}
        className={cn(PROP_CHIP, !compactLabel && "text-foreground")}
      >
        <PriorityIcon priority={priority} />
        <span className={cn(compactLabel && "max-sm:hidden")}>
          {compactLabel && priority === "none"
            ? label
            : PRIORITY_LABEL[priority]}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuRadioGroup
          value={priority}
          onValueChange={(value) => {
            if (isPriority(value)) onChange(value)
          }}
        >
          {TASK_PRIORITIES.map((item) => (
            <DropdownMenuRadioItem
              key={item}
              value={item}
              className="h-8 gap-2.5"
            >
              <PriorityIcon priority={item} />
              {PRIORITY_LABEL[item]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
