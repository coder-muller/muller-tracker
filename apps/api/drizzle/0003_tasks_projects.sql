CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"mark_shape" text DEFAULT 'anel' NOT NULL,
	"mark_palette" text DEFAULT 'espectro' NOT NULL,
	"logo" text,
	"next_number" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "projects_key_format" CHECK ("projects"."key" ~ '^[A-Z]{2,5}$'),
	CONSTRAINT "projects_name_length" CHECK (char_length("projects"."name") between 1 and 80),
	CONSTRAINT "projects_mark_shape_known" CHECK ("projects"."mark_shape" in ('grade', 'anel', 'petalas', 'barras', 'orbita', 'inicial', 'porca', 'engrenagem', 'helice', 'medidor', 'faixas', 'degraus', 'losango', 'elos')),
	CONSTRAINT "projects_mark_palette_known" CHECK ("projects"."mark_palette" in ('espectro', 'brasa', 'coral', 'ametista', 'oceano', 'petroleo', 'mata', 'cobre', 'aco', 'grafite')),
	CONSTRAINT "projects_next_number_positive" CHECK ("projects"."next_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "task_events" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"task_id" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_user_id" text,
	"actor_key_id" text,
	"actor_name" text NOT NULL,
	"kind" text NOT NULL,
	"body" text,
	"data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taskEvents_actor_type_known" CHECK ("task_events"."actor_type" in ('user', 'agent', 'system')),
	CONSTRAINT "taskEvents_kind_known" CHECK ("task_events"."kind" in ('created', 'edited', 'status', 'comment', 'claimed', 'progress', 'released', 'lease_expired', 'pr_linked', 'image_added', 'image_removed')),
	CONSTRAINT "taskEvents_body_length" CHECK ("task_events"."body" is null or char_length("task_events"."body") <= 20000)
);
--> statement-breakpoint
CREATE TABLE "task_images" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"task_id" text NOT NULL,
	"key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taskImages_size_positive" CHECK ("task_images"."width" > 0 and "task_images"."height" > 0 and "task_images"."bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"project_id" text NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'todo' NOT NULL,
	"priority" text DEFAULT 'none' NOT NULL,
	"pr_url" text,
	"created_by_user_id" text,
	"created_by_name" text NOT NULL,
	"created_by_key_id" text,
	"claimed_by_key_id" text,
	"claimed_by_name" text,
	"lease_expires_at" timestamp with time zone,
	"last_signal_at" timestamp with time zone,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_status_known" CHECK ("tasks"."status" in ('todo', 'doing', 'review', 'approved', 'done')),
	CONSTRAINT "tasks_priority_known" CHECK ("tasks"."priority" in ('urgent', 'high', 'medium', 'low', 'none')),
	CONSTRAINT "tasks_title_length" CHECK (char_length("tasks"."title") between 1 and 200),
	CONSTRAINT "tasks_description_length" CHECK (char_length("tasks"."description") <= 20000),
	CONSTRAINT "tasks_number_positive" CHECK ("tasks"."number" >= 1),
	CONSTRAINT "tasks_pr_url_format" CHECK ("tasks"."pr_url" is null or "tasks"."pr_url" ~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[1-9][0-9]*$'),
	CONSTRAINT "tasks_claim_only_when_doing" CHECK ("tasks"."status" = 'doing' or ("tasks"."claimed_by_key_id" is null and "tasks"."claimed_by_name" is null and "tasks"."lease_expires_at" is null))
);
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_organization_id_workspaces_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_organization_id_workspaces_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_events" ADD CONSTRAINT "task_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_images" ADD CONSTRAINT "task_images_organization_id_workspaces_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_images" ADD CONSTRAINT "task_images_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_organization_id_workspaces_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "projects_organizationId_key_uidx" ON "projects" USING btree ("organization_id","key");--> statement-breakpoint
CREATE INDEX "projects_organizationId_active_idx" ON "projects" USING btree ("organization_id") WHERE "projects"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "taskEvents_taskId_id_idx" ON "task_events" USING btree ("task_id","id" desc);--> statement-breakpoint
CREATE INDEX "taskImages_taskId_position_idx" ON "task_images" USING btree ("task_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "taskImages_key_uidx" ON "task_images" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_projectId_number_uidx" ON "tasks" USING btree ("project_id","number");--> statement-breakpoint
CREATE INDEX "tasks_org_project_status_id_idx" ON "tasks" USING btree ("organization_id","project_id","status","id" desc);--> statement-breakpoint
CREATE INDEX "tasks_org_status_id_idx" ON "tasks" USING btree ("organization_id","status","id" desc);--> statement-breakpoint
CREATE INDEX "tasks_lease_expires_idx" ON "tasks" USING btree ("lease_expires_at") WHERE "tasks"."status" = 'doing';