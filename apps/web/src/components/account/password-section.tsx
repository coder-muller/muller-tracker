import { useId, useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import type { z } from "zod"

import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Field, FieldLabel } from "@workspace/ui/components/field"

import { changePasswordSchema } from "@/components/account/schemas"
import { PasswordChecklist } from "@/components/auth/password-checklist"
import { SubmitButton } from "@/components/auth/submit-button"
import { FormError, TextField } from "@/components/auth/text-field"
import { useFocusFirstField } from "@/components/auth/use-focus-first-field"
import { SettingsSection } from "@/components/workspaces/settings-section"
import { useChangePassword } from "@/lib/account/mutations"
import { apiErrorMessage, isApiError } from "@/lib/api"
import { toast } from "@/lib/toast"

export function PasswordSection() {
  const [open, setOpen] = useState(false)

  return (
    <SettingsSection
      heading="Segurança"
      title="Senha"
      description="Pelo menos 8 caracteres, com uma letra maiúscula e um número."
      footer={
        <Button
          type="button"
          variant="outline"
          className="h-11 shrink-0 rounded-lg sm:h-8 sm:px-3"
          onClick={() => setOpen(true)}
        >
          Alterar senha
        </Button>
      }
    >
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <PasswordForm close={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}

function PasswordForm({ close }: { close: () => void }) {
  const checklistId = useId()
  const change = useChangePassword()
  const form = useForm<
    z.input<typeof changePasswordSchema>,
    unknown,
    z.output<typeof changePasswordSchema>
  >({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      revokeOtherSessions: true,
    },
  })
  const { errors, isSubmitting } = form.formState

  useFocusFirstField(() => form.setFocus("currentPassword"))

  async function onSubmit(values: z.output<typeof changePasswordSchema>) {
    try {
      await change.mutateAsync(values)
      close()
      toast.success(
        values.revokeOtherSessions
          ? "Senha alterada. Os outros dispositivos foram desconectados."
          : "Senha alterada."
      )
    } catch (failure) {
      const code = isApiError(failure) ? failure.code : ""
      const message = apiErrorMessage(
        failure,
        "Não foi possível alterar a senha. Tente novamente."
      )

      if (code === "INVALID_PASSWORD") {
        form.setValue("currentPassword", "")
        form.setError("currentPassword", { message })
        form.setFocus("currentPassword")
      } else if (code.startsWith("PASSWORD_")) {
        form.setError("newPassword", { message })
        form.setFocus("newPassword")
      } else {
        form.setError("root", { message })
      }
    }
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="grid gap-6"
    >
      <DialogHeader>
        <DialogTitle className="text-base">Alterar senha</DialogTitle>
        <DialogDescription className="text-pretty">
          Informe a senha atual e escolha uma nova.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4">
        <TextField
          id="password-current"
          label="Senha atual"
          password
          autoComplete="current-password"
          error={errors.currentPassword}
          {...form.register("currentPassword")}
        />
        <div className="grid gap-2.5">
          <TextField
            id="password-new"
            label="Nova senha"
            password
            autoComplete="new-password"
            hintIds={checklistId}
            error={errors.newPassword}
            {...form.register("newPassword")}
          />
          <PasswordChecklist
            id={checklistId}
            control={form.control}
            name="newPassword"
          />
        </div>

        <Controller
          control={form.control}
          name="revokeOtherSessions"
          render={({ field }) => (
            <Field orientation="horizontal" className="items-center gap-2.5">
              <Checkbox
                id="password-revoke"
                checked={field.value}
                onCheckedChange={(checked) => field.onChange(checked)}
                onBlur={field.onBlur}
              />
              <FieldLabel
                htmlFor="password-revoke"
                className="text-sm font-normal"
              >
                Sair dos outros dispositivos
              </FieldLabel>
            </Field>
          )}
        />
        <FormError error={errors.root} />
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-11 rounded-lg sm:h-8 sm:px-3"
          disabled={isSubmitting}
          onClick={close}
        >
          Cancelar
        </Button>
        <SubmitButton pending={isSubmitting} className="sm:h-10 sm:w-auto">
          Alterar senha
        </SubmitButton>
      </DialogFooter>
    </form>
  )
}
