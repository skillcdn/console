CREATE TABLE "pack_notes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"pack" text,
	"path" text,
	"body" text NOT NULL,
	"author_id" uuid NOT NULL,
	"agent" text,
	"project_id" uuid,
	"state" text DEFAULT 'open' NOT NULL,
	"outcome" text,
	"closed_by_id" uuid,
	"closed_agent" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pack_notes_state_check" CHECK ("pack_notes"."state" in ('open', 'done', 'dropped')),
	CONSTRAINT "pack_notes_closed_check" CHECK (("pack_notes"."state" = 'open') = ("pack_notes"."closed_at" is null) and ("pack_notes"."closed_at" is null) = ("pack_notes"."outcome" is null))
);
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "pack_keeper_id" uuid;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "pack_round_at" text DEFAULT '03:00';--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "pack_rounded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pack_notes" ADD CONSTRAINT "pack_notes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_notes" ADD CONSTRAINT "pack_notes_author_id_people_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_notes" ADD CONSTRAINT "pack_notes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pack_notes" ADD CONSTRAINT "pack_notes_closed_by_id_people_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pack_notes_workspace_idx" ON "pack_notes" USING btree ("workspace_id","state","created_at");--> statement-breakpoint
CREATE INDEX "pack_notes_author_idx" ON "pack_notes" USING btree ("author_id","state");--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_pack_keeper_id_people_id_fk" FOREIGN KEY ("pack_keeper_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_pack_round_at_check" CHECK ("workspaces"."pack_round_at" is null or "workspaces"."pack_round_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');