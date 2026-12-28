CREATE TABLE "meta" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"database_name" text NOT NULL,
	"database_password_sealed" text,
	"database_url_sealed" text,
	"secret_sealed" text NOT NULL,
	"secret_previous_sealed" text,
	"blob_prefix" text NOT NULL,
	"state" text NOT NULL,
	"schema_version" text,
	"migrated_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"last_active_at" timestamp with time zone,
	CONSTRAINT "workspaces_state_check" CHECK ("workspaces"."state" in ('making', 'active', 'suspended', 'deleting')),
	CONSTRAINT "workspaces_database_check" CHECK ("workspaces"."database_password_sealed" is not null or "workspaces"."database_url_sealed" is not null)
);
--> statement-breakpoint
CREATE TABLE "operator_audit" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"operator_id" uuid,
	"act" text NOT NULL,
	"workspace_id" uuid,
	"outcome" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "operator_audit_outcome_check" CHECK ("operator_audit"."outcome" in ('done', 'refused', 'failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_slug_key" ON "workspaces" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_host_key" ON "workspaces" USING btree ("host");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_database_name_key" ON "workspaces" USING btree ("database_name");--> statement-breakpoint
CREATE INDEX "operator_audit_at_idx" ON "operator_audit" USING btree ("at");--> statement-breakpoint
CREATE INDEX "operator_audit_workspace_idx" ON "operator_audit" USING btree ("workspace_id","at");--> statement-breakpoint
-- What an operator did is written once (ADR-0363): no row of the record is changed or removed
-- through the table. Written by hand; the generator knows no trigger.
CREATE FUNCTION "operator_audit_is_written_once"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'operator_audit is written once: a row of it is never changed or removed' USING ERRCODE = 'restrict_violation';
END
$$;
--> statement-breakpoint
CREATE TRIGGER "operator_audit_written_once" BEFORE UPDATE OR DELETE ON "operator_audit" FOR EACH ROW EXECUTE FUNCTION "operator_audit_is_written_once"();--> statement-breakpoint
CREATE TRIGGER "operator_audit_never_emptied" BEFORE TRUNCATE ON "operator_audit" FOR EACH STATEMENT EXECUTE FUNCTION "operator_audit_is_written_once"();
