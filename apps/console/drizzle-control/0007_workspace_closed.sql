ALTER TABLE "workspaces" DROP CONSTRAINT "workspaces_state_check";--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_closed_check" CHECK ("workspaces"."state" <> 'closed' or "workspaces"."closed_at" is not null);--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_state_check" CHECK ("workspaces"."state" in ('making', 'active', 'suspended', 'closed', 'deleting'));