CREATE TABLE "erasures" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"login" text,
	"handle" text,
	"login_shared" boolean NOT NULL,
	"handle_shared" boolean NOT NULL,
	"left_at" timestamp with time zone,
	"line" bigint NOT NULL,
	"step" text NOT NULL,
	"feed_at" bigint NOT NULL,
	"reached" text,
	"settles_at" timestamp with time zone NOT NULL,
	"tried_at" timestamp with time zone,
	CONSTRAINT "erasures_step_check" CHECK ("erasures"."step" in ('feed', 'signals', 'labels', 'settling', 'lines_since', 'labels_again', 'records')),
	CONSTRAINT "erasures_names_check" CHECK ("erasures"."step" in ('feed', 'signals') or ("erasures"."login" is null and "erasures"."handle" is null))
);
--> statement-breakpoint
ALTER TABLE "erasures" ADD CONSTRAINT "erasures_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erasures" ADD CONSTRAINT "erasures_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_text_idx" ON "transcript"."events" USING btree ("text_sha256") WHERE "transcript"."events"."text_sha256" is not null;