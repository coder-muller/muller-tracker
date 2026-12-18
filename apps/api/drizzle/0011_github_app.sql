CREATE TABLE "github_app" (
	"id" text PRIMARY KEY DEFAULT 'app' NOT NULL,
	"app_id" bigint NOT NULL,
	"slug" text NOT NULL,
	"owner_login" text NOT NULL,
	"html_url" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_enc" text NOT NULL,
	"private_key_enc" text NOT NULL,
	"webhook_secret_enc" text,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_app_single_row" CHECK ("github_app"."id" = 'app')
);
--> statement-breakpoint
CREATE TABLE "github_connections" (
	"user_id" text PRIMARY KEY NOT NULL,
	"github_user_id" bigint NOT NULL,
	"login" text NOT NULL,
	"avatar_url" text,
	"access_token_enc" text NOT NULL,
	"access_expires_at" timestamp with time zone,
	"refresh_token_enc" text,
	"refresh_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github_installations" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"installation_id" bigint NOT NULL,
	"account_login" text NOT NULL,
	"account_type" text NOT NULL,
	"repository_selection" text NOT NULL,
	"merge_method" text DEFAULT 'squash' NOT NULL,
	"installed_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_installations_merge_method_known" CHECK ("github_installations"."merge_method" in ('merge', 'squash', 'rebase'))
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "review_head_sha" text;--> statement-breakpoint
ALTER TABLE "github_app" ADD CONSTRAINT "github_app_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_connections" ADD CONSTRAINT "github_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_installations" ADD CONSTRAINT "github_installations_organization_id_workspaces_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_installations" ADD CONSTRAINT "github_installations_installed_by_user_id_users_id_fk" FOREIGN KEY ("installed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "githubInstallations_installationId_idx" ON "github_installations" USING btree ("installation_id");--> statement-breakpoint
-- task.merge joins the catalog. Members whose stored access was every permission
-- before it ("Acesso total") keep reading as full access; nobody else gets it.
UPDATE "member_access"
SET "permissions" = jsonb_set("permissions", '{task}', ("permissions"->'task') || '["merge"]'::jsonb, true),
    "updated_at" = now()
WHERE "permissions" @> '{"organization":["update"],"member":["update","delete"],"invitation":["create","cancel"],"audit":["read"],"project":["create","update","archive"],"task":["delete"],"agent":["create"]}'::jsonb
  AND NOT ("permissions"->'task' ? 'merge');
