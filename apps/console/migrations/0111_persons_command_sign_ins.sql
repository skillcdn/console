-- A command signs in as the account itself for an agent account alone (ADR-0084). What a person is
-- signed in with so is ended as every session is: it lets nobody in and stands among their past
-- sign-ins (ADR-0256), with the end that is nobody's act. One that ended, or whose time ran out, stays as it is.
UPDATE "sessions" SET "ended_at" = now(), "ended_by" = 'expired', "expires_at" = now(), "token_hash" = NULL FROM "people" WHERE "people"."id" = "sessions"."person_id" AND "people"."kind" = 'person' AND "sessions"."kind" = 'command' AND "sessions"."ended_at" IS NULL AND "sessions"."expires_at" > now();
