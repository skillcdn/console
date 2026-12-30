ALTER TABLE "sessions" ADD COLUMN "made_by_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_made_by_id_people_id_fk" FOREIGN KEY ("made_by_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_made_by_idx" ON "sessions" USING btree ("made_by_id") WHERE "sessions"."made_by_id" is not null;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_made_by_check" CHECK (("sessions"."made_by_id" is not null) = ("sessions"."made_for" is not distinct from 'environment'));