ALTER TABLE "listings" ADD COLUMN "role" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "admins_listed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_role_check" CHECK ("listings"."role" in ('admin'));