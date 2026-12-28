CREATE TABLE "workspace_identities" (
	"provider" text NOT NULL,
	"account_id" text NOT NULL,
	"workspace_id" uuid NOT NULL,
	CONSTRAINT "workspace_identities_provider_account_id_workspace_id_pk" PRIMARY KEY("provider","account_id","workspace_id")
);
--> statement-breakpoint
CREATE TABLE "workspace_invitations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"code_hash" text NOT NULL,
	"limit_set" text,
	"for_provider" text,
	"for_login" text,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"workspace_id" uuid,
	"used_by_provider" text,
	"used_by_account_id" text
);
--> statement-breakpoint
ALTER TABLE "workspace_identities" ADD CONSTRAINT "workspace_identities_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_identities_workspace_idx" ON "workspace_identities" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_invitations_code_hash_key" ON "workspace_invitations" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "workspace_invitations_expires_idx" ON "workspace_invitations" USING btree ("expires_at");