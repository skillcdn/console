CREATE TABLE "agent_listens" (
	"person_id" uuid NOT NULL,
	"source" text NOT NULL,
	"place" text NOT NULL,
	"off" boolean DEFAULT false NOT NULL,
	"agent" text,
	"set_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_listens_person_id_source_place_pk" PRIMARY KEY("person_id","source","place")
);
--> statement-breakpoint
ALTER TABLE "agent_runners" ADD COLUMN "listens" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_listens" ADD CONSTRAINT "agent_listens_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;