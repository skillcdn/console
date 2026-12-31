ALTER TABLE "erasures" ADD COLUMN "called" jsonb;--> statement-breakpoint
ALTER TABLE "erasures" ADD COLUMN "files" text[];--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "erase_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "erase_by_id" uuid;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "erase_agent" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "erase_put_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_erase_by_id_people_id_fk" FOREIGN KEY ("erase_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "people_erase_at_idx" ON "people" USING btree ("erase_at") WHERE "people"."erase_at" is not null;--> statement-breakpoint
ALTER TABLE "erasures" ADD CONSTRAINT "erasures_called_check" CHECK ("erasures"."step" = 'feed' or "erasures"."called" is null);--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_erase_at_check" CHECK (case when "people"."erase_at" is null then "people"."erase_by_id" is null and "people"."erase_agent" is null and not "people"."erase_put_off" else "people"."erase_by_id" is not null and "people"."status" = 'deactivated' and "people"."erased_at" is null end);