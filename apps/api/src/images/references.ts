import {
  projects,
  taskDeliveryImages,
  taskImages,
  users,
  workspaces,
} from "../db/schema"
import { IMAGE_PATH_PREFIX } from "./shared"

/** Every column that points at an image, as `before` plus its key. */
export const IMAGE_COLUMNS = [
  {
    label: "foto da pessoa",
    id: users.id,
    value: users.image,
    before: IMAGE_PATH_PREFIX,
  },
  {
    label: "logo do workspace",
    id: workspaces.id,
    value: workspaces.logo,
    before: IMAGE_PATH_PREFIX,
  },
  {
    label: "logo do projeto",
    id: projects.id,
    value: projects.logo,
    before: IMAGE_PATH_PREFIX,
  },
  {
    label: "print",
    id: taskImages.id,
    value: taskImages.key,
    before: "",
  },
  {
    label: "imagem de entrega",
    id: taskDeliveryImages.id,
    value: taskDeliveryImages.key,
    before: "",
  },
]
