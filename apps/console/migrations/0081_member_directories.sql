CREATE TABLE "member_directories" (
	"workspace_id" uuid NOT NULL,
	"host" text NOT NULL,
	"token" text,
	"account" text,
	"domain" text,
	"connected_by_id" uuid,
	"connected_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"members" integer,
	"failing_since" timestamp with time zone,
	"failure" text,
	"told_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "member_directories_workspace_id_host_pk" PRIMARY KEY("workspace_id","host"),
	CONSTRAINT "member_directories_host_check" CHECK ("member_directories"."host" in ('gh', 'google'))
);
--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "out_of_directory_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "member_directories" ADD CONSTRAINT "member_directories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_directories" ADD CONSTRAINT "member_directories_connected_by_id_people_id_fk" FOREIGN KEY ("connected_by_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;