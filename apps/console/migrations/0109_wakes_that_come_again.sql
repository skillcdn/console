ALTER TABLE "agent_wakes" ADD COLUMN "every" jsonb;--> statement-breakpoint
ALTER TABLE "agent_wakes" ADD COLUMN "zone" text;--> statement-breakpoint
ALTER TABLE "agent_wakes" ADD COLUMN "raised" integer;--> statement-breakpoint
ALTER TABLE "agent_wakes" ADD COLUMN "raised_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_wakes" ADD COLUMN "passed" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_wakes" ADD COLUMN "passed_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_wakes" ADD COLUMN "taken_session" uuid;--> statement-breakpoint
ALTER TABLE "agent_wakes" ADD COLUMN "taken_n" integer;