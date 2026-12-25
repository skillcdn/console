CREATE TABLE "plugin_notices" (
	"workspace_id" uuid NOT NULL,
	"plugin_key" text NOT NULL,
	"notice" text NOT NULL,
	"person_id" uuid NOT NULL,
	"occasion" text DEFAULT '' NOT NULL,
	"shown_at" timestamp with time zone,
	"said" jsonb,
	"cleared_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"told_event_id" bigint,
	"told_at" timestamp with time zone,
	CONSTRAINT "plugin_notices_workspace_id_plugin_key_notice_person_id_pk" PRIMARY KEY("workspace_id","plugin_key","notice","person_id")
);
--> statement-breakpoint
ALTER TABLE "plugin_installs" ADD COLUMN "notices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "plugin_notices" ADD CONSTRAINT "plugin_notices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plugin_notices" ADD CONSTRAINT "plugin_notices_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plugin_notices_person_idx" ON "plugin_notices" USING btree ("person_id");--> statement-breakpoint
DROP TABLE "plugin_first_steps" CASCADE;--> statement-breakpoint
ALTER TABLE "plugin_installs" DROP COLUMN "open_steps";