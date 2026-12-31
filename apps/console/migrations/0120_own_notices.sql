CREATE TABLE "own_notices" (
	"workspace_id" uuid NOT NULL,
	"notice" text NOT NULL,
	"item" text NOT NULL,
	"what" text NOT NULL,
	"broken_at" timestamp with time zone NOT NULL,
	"gone_at" timestamp with time zone,
	"well_at" timestamp with time zone,
	CONSTRAINT "own_notices_workspace_id_notice_item_pk" PRIMARY KEY("workspace_id","notice","item")
);
--> statement-breakpoint
ALTER TABLE "tokens" ADD COLUMN "replaced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "own_notices" ADD CONSTRAINT "own_notices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- A token of a release before this one is replaced by the newest of its name and its holder, by when that was made (ADR-0404).
UPDATE "tokens" SET "replaced_at" = "newest"."made_at" FROM (SELECT "person_id", "name", max("created_at") AS "made_at" FROM "tokens" GROUP BY "person_id", "name") AS "newest" WHERE "tokens"."person_id" = "newest"."person_id" AND "tokens"."name" = "newest"."name" AND "tokens"."created_at" < "newest"."made_at";
