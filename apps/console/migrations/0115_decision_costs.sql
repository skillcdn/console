ALTER TABLE "decisions" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "cost" text;--> statement-breakpoint
ALTER TABLE "decisions" ADD COLUMN "answer_relayed" boolean DEFAULT false NOT NULL;