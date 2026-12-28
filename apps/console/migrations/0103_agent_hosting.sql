CREATE TABLE "agent_hosted" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"held_by" uuid,
	"state" jsonb,
	"kept" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"waits" text,
	"resting_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runner_role" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"instance" uuid NOT NULL,
	"version" text NOT NULL,
	"heard_at" timestamp with time zone NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "made_for" text;--> statement-breakpoint
ALTER TABLE "agent_hosted" ADD CONSTRAINT "agent_hosted_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_role" ADD CONSTRAINT "runner_role_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_made_for_check" CHECK ("sessions"."made_for" in ('runner', 'environment'));