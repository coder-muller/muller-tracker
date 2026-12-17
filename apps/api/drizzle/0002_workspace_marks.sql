ALTER TABLE "workspaces" ADD COLUMN "mark_shape" text DEFAULT 'anel' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "mark_palette" text DEFAULT 'espectro' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_mark_shape_known" CHECK ("workspaces"."mark_shape" in ('grade', 'anel', 'petalas', 'barras', 'orbita', 'inicial', 'porca', 'engrenagem', 'helice', 'medidor', 'faixas', 'degraus', 'losango', 'elos'));--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_mark_palette_known" CHECK ("workspaces"."mark_palette" in ('espectro', 'brasa', 'coral', 'ametista', 'oceano', 'petroleo', 'mata', 'cobre', 'aco', 'grafite'));--> statement-breakpoint
-- Existing workspaces get a mark picked from their id, so it is the same on every run.
UPDATE "workspaces" SET
  "mark_shape" = (ARRAY['grade', 'anel', 'petalas', 'barras', 'orbita', 'inicial', 'porca', 'engrenagem', 'helice', 'medidor', 'faixas', 'degraus', 'losango', 'elos'])[1 + mod(abs(hashtext("id")::bigint), 14)::int],
  "mark_palette" = (ARRAY['espectro', 'brasa', 'coral', 'ametista', 'oceano', 'petroleo', 'mata', 'cobre', 'aco', 'grafite'])[1 + mod(abs(hashtext("id" || 'palette')::bigint), 10)::int];--> statement-breakpoint
-- Generated DiceBear logos are gone: the drawn mark takes their place.
UPDATE "workspaces" SET "logo" = NULL WHERE "logo" LIKE 'https://api.dicebear.com/%';
