CREATE TABLE "agent_secret_approvals" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"person_id" uuid NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"within" text NOT NULL,
	"approved_by_id" uuid,
	"agent" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" DROP CONSTRAINT "agent_secret_accesses_action_check";--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" ADD COLUMN "host" text;--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" ADD COLUMN "within" text;--> statement-breakpoint
ALTER TABLE "agent_secret_approvals" ADD CONSTRAINT "agent_secret_approvals_approved_by_id_people_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_secret_approvals" ADD CONSTRAINT "agent_secret_approvals_secret_fk" FOREIGN KEY ("person_id","name") REFERENCES "public"."agent_secrets"("person_id","name") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_secret_approvals_sign_in_key" ON "agent_secret_approvals" USING btree ("person_id","name","host","within");--> statement-breakpoint
ALTER TABLE "agent_secret_accesses" ADD CONSTRAINT "agent_secret_accesses_action_check" CHECK ("agent_secret_accesses"."action" in ('set', 'read', 'removed', 'approved', 'revoked'));