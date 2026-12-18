ALTER TABLE "audit_log" ADD COLUMN "actor_key_id" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "actor_avatar" jsonb;--> statement-breakpoint
CREATE INDEX "auditLog_organizationId_actorKeyId_createdAt_idx" ON "audit_log" USING btree ("organization_id","actor_key_id","created_at");