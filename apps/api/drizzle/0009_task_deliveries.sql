CREATE TABLE "task_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"task_id" text NOT NULL,
	"round" integer NOT NULL,
	"actor_key_id" text,
	"actor_name" text NOT NULL,
	"actor_avatar" jsonb,
	"actor_client" jsonb,
	"summary" text NOT NULL,
	"verified" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"not_verified" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taskDeliveries_round_positive" CHECK ("task_deliveries"."round" >= 1),
	CONSTRAINT "taskDeliveries_summary_length" CHECK (char_length("task_deliveries"."summary") between 1 and 20000),
	CONSTRAINT "taskDeliveries_notes_length" CHECK ("task_deliveries"."notes" is null or char_length("task_deliveries"."notes") <= 10000),
	CONSTRAINT "taskDeliveries_lists_size" CHECK (jsonb_typeof("task_deliveries"."verified") = 'array' and jsonb_array_length("task_deliveries"."verified") <= 20 and jsonb_typeof("task_deliveries"."not_verified") = 'array' and jsonb_array_length("task_deliveries"."not_verified") <= 20)
);
--> statement-breakpoint
CREATE TABLE "task_delivery_images" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"delivery_id" text NOT NULL,
	"key" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taskDeliveryImages_size_positive" CHECK ("task_delivery_images"."width" > 0 and "task_delivery_images"."height" > 0 and "task_delivery_images"."bytes" > 0),
	CONSTRAINT "taskDeliveryImages_caption_length" CHECK (char_length("task_delivery_images"."caption") <= 200)
);
--> statement-breakpoint
ALTER TABLE "task_deliveries" ADD CONSTRAINT "task_deliveries_organization_id_workspaces_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_deliveries" ADD CONSTRAINT "task_deliveries_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_delivery_images" ADD CONSTRAINT "task_delivery_images_organization_id_workspaces_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_delivery_images" ADD CONSTRAINT "task_delivery_images_delivery_id_task_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."task_deliveries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "taskDeliveries_taskId_round_uidx" ON "task_deliveries" USING btree ("task_id","round");--> statement-breakpoint
CREATE INDEX "taskDeliveryImages_deliveryId_position_idx" ON "task_delivery_images" USING btree ("delivery_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "taskDeliveryImages_key_uidx" ON "task_delivery_images" USING btree ("key");