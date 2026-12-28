ALTER TABLE "people" DROP CONSTRAINT "people_agent_check";--> statement-breakpoint
ALTER TABLE "people" DROP CONSTRAINT "people_agent_standing_check";--> statement-breakpoint
ALTER TABLE "people" DROP CONSTRAINT "people_signed_in_check";--> statement-breakpoint
DROP INDEX "people_unbound_login_key";--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "erased_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "erased_handle" text;--> statement-breakpoint
CREATE UNIQUE INDEX "people_erased_handle_key" ON "people" USING btree ("workspace_id","erased_handle") WHERE "people"."erased_handle" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "people_unbound_login_key" ON "people" USING btree ("workspace_id","host",lower("login")) WHERE "people"."host_account_id" is null and "people"."erased_at" is null;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_erased_check" CHECK ("people"."erased_at" is null or ("people"."status" = 'deactivated' and "people"."role" = 'member' and "people"."host_account_id" is null and "people"."name" is null and "people"."avatar_url" is null and "people"."email" is null and "people"."handle" is null and "people"."title" is null and "people"."avatar_seed" is null and "people"."avatar_parts" is null and "people"."manager_id" is null and "people"."language" is null and "people"."home" is null and "people"."notifications" is null and "people"."last_login_at" is null));--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_erased_handle_check" CHECK ("people"."erased_handle" is null or "people"."erased_at" is not null);--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_agent_check" CHECK ("people"."erased_at" is not null or (("people"."kind" = 'agent') = ("people"."handle" is not null) and ("people"."kind" = 'agent') = ("people"."avatar_parts" is not null)));--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_agent_standing_check" CHECK ("people"."kind" <> 'agent' or "people"."manager_id" is not null or "people"."erased_at" is not null);--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_signed_in_check" CHECK ("people"."kind" = 'agent' or "people"."erased_at" is not null or ("people"."host_account_id" is not null and "people"."last_login_at" is not null));