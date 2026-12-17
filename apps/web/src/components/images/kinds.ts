import type { ImageSlotKind } from "@/lib/images/undo"

export type ImageKind = "user" | "workspace"

/** The two places an image is edited, with their shape and their words. */
export const KINDS = {
  user: {
    slot: "photo",
    shape: "circle",
    /** Edge of the avatar in settings rows, in px (fixed: no layout shift). */
    size: 64,
    label: "Foto",
    description: "Aparece no seu menu e para as pessoas dos seus workspaces.",
    pick: "Enviar foto",
    replace: "Trocar foto",
    remove: "Remover foto",
    removed: "Foto removida",
    updated: "Foto atualizada",
    cropTitle: "Ajustar foto",
    cropHint: "Arraste e use o zoom para enquadrar.",
    stage: "Enquadramento da foto",
    save: "Salvar foto",
    uploading: "Enviando foto",
    uploadFailed: "Não foi possível enviar a foto.",
    removeFailed: "Não foi possível remover a foto. Tente novamente.",
  },
  workspace: {
    slot: "logo",
    shape: "square",
    size: 64,
    label: "Logo",
    description: "Aparece no seletor de workspaces e nos convites.",
    pick: "Enviar logo",
    replace: "Trocar logo",
    remove: "Remover logo",
    removed: "Logo removido",
    updated: "Logo atualizado",
    cropTitle: "Ajustar logo",
    cropHint: "Arraste e use o zoom para enquadrar.",
    stage: "Enquadramento do logo",
    save: "Salvar logo",
    uploading: "Enviando logo",
    uploadFailed: "Não foi possível enviar o logo.",
    removeFailed: "Não foi possível remover o logo. Tente novamente.",
  },
} as const satisfies Record<
  ImageKind,
  { slot: ImageSlotKind; shape: string } & Record<string, unknown>
>

export type CropShape = (typeof KINDS)[ImageKind]["shape"]

/** The mask and the slot share one corner radius, so the crop previews true. */
export const SHAPE_RADIUS: Record<CropShape, string> = {
  circle: "rounded-full",
  square: "rounded-[22%]",
}
