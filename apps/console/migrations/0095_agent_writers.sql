CREATE TABLE "agent_writers" (
	"person_id" uuid NOT NULL,
	"source" text NOT NULL,
	"writer" text NOT NULL,
	"how" text NOT NULL,
	"agent" text,
	"set_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_writers_person_id_source_writer_pk" PRIMARY KEY("person_id","source","writer"),
	CONSTRAINT "agent_writers_how_check" CHECK ("agent_writers"."how" in ('now', 'gathered', 'off'))
);
--> statement-breakpoint
ALTER TABLE "agent_writers" ADD CONSTRAINT "agent_writers_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;