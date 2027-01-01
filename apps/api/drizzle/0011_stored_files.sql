CREATE TABLE "stored_files" (
	"key" text PRIMARY KEY NOT NULL,
	"file_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "storedFiles_fileId_uidx" ON "stored_files" USING btree ("file_id");