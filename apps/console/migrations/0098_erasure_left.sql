ALTER TABLE "people" ADD COLUMN "erased_months_away" text[];--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "erased_feed_left" boolean;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_erased_left_check" CHECK (("people"."erased_months_away" is null and "people"."erased_feed_left" is null) or "people"."erased_at" is not null);