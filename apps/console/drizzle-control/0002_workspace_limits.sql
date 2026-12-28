ALTER TABLE "workspaces" ADD COLUMN "limit_set" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "limits" jsonb;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "limits_until" timestamp with time zone;