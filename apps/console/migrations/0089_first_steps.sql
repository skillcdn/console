CREATE TABLE "plugin_first_steps" (
	"workspace_id" uuid NOT NULL,
	"plugin_key" text NOT NULL,
	"step" text NOT NULL,
	"person_id" uuid NOT NULL,
	"done_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"asked_event_id" bigint,
	CONSTRAINT "plugin_first_steps_workspace_id_plugin_key_step_person_id_pk" PRIMARY KEY("workspace_id","plugin_key","step","person_id")
);
--> statement-breakpoint
ALTER TABLE "plugin_installs" ADD COLUMN "open_steps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "plugin_first_steps" ADD CONSTRAINT "plugin_first_steps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plugin_first_steps" ADD CONSTRAINT "plugin_first_steps_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plugin_first_steps_person_idx" ON "plugin_first_steps" USING btree ("person_id");