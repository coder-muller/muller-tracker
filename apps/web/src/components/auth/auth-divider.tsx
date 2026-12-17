import { Separator } from "@workspace/ui/components/separator"

export function AuthDivider({ label = "ou" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3" aria-hidden>
      <Separator className="w-auto flex-1" />
      <span className="text-xs text-muted-foreground">{label}</span>
      <Separator className="w-auto flex-1" />
    </div>
  )
}
