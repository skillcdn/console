ALTER TABLE "agent_secret_accesses" DROP CONSTRAINT "agent_secret_accesses_action_check";--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" ADD COLUMN "place" text;--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" ADD COLUMN "to_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" ADD CONSTRAINT "agent_secret_accesses_to_id_people_id_fk" FOREIGN KEY ("to_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" ADD CONSTRAINT "agent_secret_accesses_action_check" CHECK ("agent_secret_accesses"."action" in ('set', 'read', 'removed', 'approved', 'revoked', 'said'));