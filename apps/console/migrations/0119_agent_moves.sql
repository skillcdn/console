CREATE TABLE "agent_moves" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"to" text,
	"driver" text NOT NULL,
	"asked_by_id" uuid NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"brought" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stays" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"needs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"said_at" timestamp with time zone,
	"again_at" timestamp with time zone,
	"moved_at" timestamp with time zone,
	"told" integer,
	"owes" jsonb,
	CONSTRAINT "agent_moves_to_check" CHECK ("agent_moves"."to" in ('cloud', 'machine')),
	CONSTRAINT "agent_moves_word_check" CHECK ("agent_moves"."told" is null or "agent_moves"."owes" is null)
);
--> statement-breakpoint
ALTER TABLE "agent_hosted" ADD COLUMN "queued_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_moves" ADD CONSTRAINT "agent_moves_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_moves" ADD CONSTRAINT "agent_moves_asked_by_id_people_id_fk" FOREIGN KEY ("asked_by_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_moves_asker_idx" ON "agent_moves" USING btree ("asked_by_id");