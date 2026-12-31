ALTER TABLE "people" ADD COLUMN "came_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "configured_name" text;--> statement-breakpoint
-- An agent account that was here before this was kept, and signed in nowhere itself: by what its
-- runner said of itself, or by a session made for a run of it, or for an environment that used it.
UPDATE "people" SET "came_at" = "came"."at" FROM (
  SELECT "person_id", min("at") AS "at" FROM (
    SELECT "person_id", "heard_at" AS "at" FROM "agent_runners" WHERE "heard_at" IS NOT NULL
    UNION ALL
    SELECT "person_id", "last_seen_at" FROM "sessions" WHERE "made_for" IS NOT NULL AND "last_seen_at" > 'epoch'
  ) AS "seen" GROUP BY "person_id"
) AS "came" WHERE "came"."person_id" = "people"."id" AND "people"."kind" = 'agent' AND "people"."last_login_at" IS NULL AND "people"."erased_at" IS NULL;
