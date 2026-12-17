ALTER TABLE "tasks" DROP CONSTRAINT "tasks_claim_only_when_doing";--> statement-breakpoint
ALTER TABLE "task_events" ADD COLUMN "actor_avatar" jsonb;--> statement-breakpoint
ALTER TABLE "task_events" ADD COLUMN "actor_client" jsonb;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "created_by_avatar" jsonb;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "claimed_by_avatar" jsonb;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "claimed_by_client" jsonb;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_claim_only_when_doing" CHECK ("tasks"."status" = 'doing' or ("tasks"."claimed_by_key_id" is null and "tasks"."claimed_by_name" is null and "tasks"."claimed_by_avatar" is null and "tasks"."claimed_by_client" is null and "tasks"."lease_expires_at" is null));