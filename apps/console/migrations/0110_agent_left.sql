ALTER TABLE "agent_hosted" ADD COLUMN "left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_hosted" ADD COLUMN "behind" jsonb;