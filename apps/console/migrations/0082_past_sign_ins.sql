ALTER TABLE "sessions" ALTER COLUMN "token_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "signed_in_with" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "ended_by" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_signed_in_with_check" CHECK ("sessions"."signed_in_with" in ('gh', 'google'));--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_ended_by_check" CHECK ("sessions"."ended_by" in ('sign_out', 'ended', 'supervisor', 'expired'));--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_ended_check" CHECK (("sessions"."ended_at" is null) = ("sessions"."ended_by" is null) and ("sessions"."ended_at" is null) = ("sessions"."token_hash" is not null));