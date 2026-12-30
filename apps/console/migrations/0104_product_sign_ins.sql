CREATE TABLE "agent_product_links" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid NOT NULL,
	"driver" text NOT NULL,
	"state" text NOT NULL,
	"started_by_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"held_by" uuid,
	"link" text,
	"code" text,
	"takes_code" boolean DEFAULT false NOT NULL,
	"answer" text,
	"problem" text,
	CONSTRAINT "agent_product_links_driver_check" CHECK ("agent_product_links"."driver" in ('codex-cloud', 'claude-cloud')),
	CONSTRAINT "agent_product_links_state_check" CHECK ("agent_product_links"."state" in ('asked', 'shown', 'sent', 'failed')),
	CONSTRAINT "agent_product_links_failed_check" CHECK ("agent_product_links"."state" <> 'failed' or ("agent_product_links"."link" is null and "agent_product_links"."code" is null and "agent_product_links"."answer" is null))
);
--> statement-breakpoint
CREATE TABLE "agent_product_sign_ins" (
	"person_id" uuid NOT NULL,
	"driver" text NOT NULL,
	"version" bigint NOT NULL,
	"sealed" text NOT NULL,
	"form" text NOT NULL,
	"linked_by_id" uuid NOT NULL,
	"linked_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"out_at" timestamp with time zone,
	"told_days" integer,
	CONSTRAINT "agent_product_sign_ins_person_id_driver_pk" PRIMARY KEY("person_id","driver"),
	CONSTRAINT "agent_product_sign_ins_driver_check" CHECK ("agent_product_sign_ins"."driver" in ('codex-cloud', 'claude-cloud')),
	CONSTRAINT "agent_product_sign_ins_form_check" CHECK ("agent_product_sign_ins"."form" in ('page', 'file'))
);
--> statement-breakpoint
ALTER TABLE "agent_product_links" ADD CONSTRAINT "agent_product_links_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_product_links" ADD CONSTRAINT "agent_product_links_started_by_id_people_id_fk" FOREIGN KEY ("started_by_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_product_sign_ins" ADD CONSTRAINT "agent_product_sign_ins_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_product_sign_ins" ADD CONSTRAINT "agent_product_sign_ins_linked_by_id_people_id_fk" FOREIGN KEY ("linked_by_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_product_links_id_idx" ON "agent_product_links" USING btree ("id");--> statement-breakpoint
CREATE INDEX "agent_product_links_starter_idx" ON "agent_product_links" USING btree ("started_by_id");--> statement-breakpoint
CREATE INDEX "agent_product_sign_ins_linker_idx" ON "agent_product_sign_ins" USING btree ("linked_by_id");