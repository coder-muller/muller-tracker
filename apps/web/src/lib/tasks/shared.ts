/**
 * The vocabulary of projects and tasks as the screens use it. It all comes
 * from `api/tasks-shared` (the contract both sides build against); the names
 * here are the ones the screens read.
 */
export {
  DEFAULT_STATUS_FILTER as DEFAULT_STATUSES,
  DESCRIPTION_MAX,
  EVENTS_FIRST_PAGE,
  EVENTS_NEXT_PAGE,
  PRIORITIES as TASK_PRIORITIES,
  PRIORITY_LABEL,
  PROJECT_NAME_MAX,
  STATUS_LABEL,
  STATUS_ORDER,
  suggestProjectKey,
  TASK_IMAGES_MAX,
  TASK_IMAGE_MAX_BYTES,
  taskCode,
  TITLE_MAX,
  normalizeProjectKey,
  isProjectKey,
} from "api/tasks-shared"
export type {
  DeliveryImage,
  EarlierDelivery,
  Priority as TaskPriority,
  TaskDetail,
  TaskEventsPage,
  TaskImage,
  TaskRow,
  TaskStatus,
  WireDelivery as Delivery,
  WireProject as Project,
  WireTaskEvent as TaskEvent,
} from "api/tasks-shared"
