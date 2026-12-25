ALTER TABLE "plugin_notices" ADD COLUMN "item" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "plugin_notices" DROP CONSTRAINT "plugin_notices_workspace_id_plugin_key_notice_person_id_pk";--> statement-breakpoint
ALTER TABLE "plugin_notices" ADD CONSTRAINT "plugin_notices_workspace_id_plugin_key_notice_person_id_item_pk" PRIMARY KEY("workspace_id","plugin_key","notice","person_id","item");--> statement-breakpoint
UPDATE "plugin_installs" SET "notices" = (
	SELECT jsonb_object_agg("notice"."key", jsonb_build_object('', "notice"."value" || jsonb_build_object('shownAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))))
	FROM jsonb_each("plugin_installs"."notices") AS "notice"
) WHERE "notices" <> '{}'::jsonb;
