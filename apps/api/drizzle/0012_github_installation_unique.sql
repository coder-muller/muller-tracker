DROP INDEX "githubInstallations_installationId_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "githubInstallations_installationId_idx" ON "github_installations" USING btree ("installation_id");