ALTER TABLE "connect_requests" ADD COLUMN "client_country" text;--> statement-breakpoint
ALTER TABLE "connect_requests" ADD COLUMN "client_region" text;--> statement-breakpoint
ALTER TABLE "connect_requests" ADD COLUMN "client_city" text;--> statement-breakpoint
ALTER TABLE "connect_requests" ADD COLUMN "user_agent" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "region" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "signed_in_address" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "signed_in_country" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "signed_in_region" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "signed_in_city" text;