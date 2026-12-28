// Holds the check of the migrations (scripts/check-migrations.mjs) to what it says: which
// files it reads, what it finds in one, and what answers for a statement that does not only add.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-migrations.mjs";

const { findingsOf, frozenAt, promisedAt, readAt, since, statementsOf } = check;

const whats = (sql) => findingsOf(sql).map(({ what }) => what);

test("passes what only adds, as drizzle-kit writes it", () => {
  const sql = [
    'CREATE TABLE "berths" (',
    '\t"id" uuid PRIMARY KEY NOT NULL,',
    '\t"vessel_id" uuid NOT NULL,',
    '\t"length" integer',
    ");",
    "--> statement-breakpoint",
    'ALTER TABLE "vessels" ADD COLUMN "draught" integer;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD COLUMN "flag" text DEFAULT \'\' NOT NULL;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD COLUMN IF NOT EXISTS "berth_number" bigint GENERATED ALWAYS AS IDENTITY NOT NULL;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD COLUMN "arrival" bigserial NOT NULL;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD CONSTRAINT "vessels_draught_check" CHECK ("vessels"."draught" IS NOT NULL OR "vessels"."flag" = \'\');--> statement-breakpoint',
    'ALTER TABLE "vessels" DROP CONSTRAINT "vessels_old_check";--> statement-breakpoint',
    'ALTER TABLE "vessels" RENAME CONSTRAINT "vessels_a" TO "vessels_b";--> statement-breakpoint',
    'ALTER TABLE "vessels" ALTER COLUMN "draught" SET DEFAULT 4;--> statement-breakpoint',
    'ALTER TABLE "vessels" ALTER COLUMN "draught" DROP NOT NULL;--> statement-breakpoint',
    'CREATE INDEX "vessels_flag_idx" ON "vessels" USING btree ("flag");--> statement-breakpoint',
    'ALTER INDEX "vessels_flag_idx" RENAME TO "vessels_by_flag_idx";--> statement-breakpoint',
    'DROP INDEX "vessels_old_idx";--> statement-breakpoint',
    'UPDATE "vessels" SET "flag" = \'none\' WHERE "flag" = \'\';',
  ].join("\n");
  assert.deepEqual(findingsOf(sql), []);
});

test("refuses what takes something from the release before, by its line", () => {
  const sql = [
    'ALTER TABLE "vessels" ADD COLUMN "draught" integer;--> statement-breakpoint',
    'DROP TABLE "berths" CASCADE;--> statement-breakpoint',
    'ALTER TABLE "vessels" DROP COLUMN "flag";--> statement-breakpoint',
    'ALTER TABLE "vessels"',
    '  ADD COLUMN "owner_id" uuid NOT NULL;',
    'ALTER TABLE "vessels" ALTER COLUMN "draught" SET NOT NULL;',
    'ALTER TABLE "vessels" ALTER COLUMN "draught" SET DATA TYPE smallint;',
    'ALTER TABLE "vessels" RENAME COLUMN "flag" TO "ensign";',
    'ALTER TABLE "vessels" RENAME TO "ships";',
    'ALTER TABLE "vessels" ALTER COLUMN "flag" DROP DEFAULT;',
  ].join("\n");
  assert.deepEqual(findingsOf(sql), [
    { line: 2, what: "drops a table" },
    { line: 3, what: "drops a column" },
    { line: 4, what: "adds a column that must be filled and has no default" },
    { line: 6, what: "makes a column one that must be filled" },
    { line: 7, what: "changes the type of a column" },
    { line: 8, what: "names a table or a column anew" },
    { line: 9, what: "names a table or a column anew" },
    { line: 10, what: "takes the default from a column" },
  ]);
});

test("reads a statement written by hand: no quotes, no COLUMN, small letters, several at once", () => {
  assert.deepEqual(whats("alter table vessels drop flag;"), ["drops a column"]);
  assert.deepEqual(whats("alter table if exists only vessels drop if exists flag cascade;"), [
    "drops a column",
  ]);
  assert.deepEqual(whats("ALTER TABLE vessels RENAME flag TO ensign;"), [
    "names a table or a column anew",
  ]);
  assert.deepEqual(
    whats("ALTER TABLE vessels ALTER draught TYPE smallint USING draught::smallint;"),
    ["changes the type of a column"],
  );
  assert.deepEqual(whats("ALTER TABLE vessels ADD owner_id uuid NOT NULL;"), [
    "adds a column that must be filled and has no default",
  ]);
  assert.deepEqual(
    whats(
      "ALTER TABLE vessels ADD COLUMN a text DEFAULT 'x' NOT NULL, ADD COLUMN b text NOT NULL, DROP CONSTRAINT c, DROP COLUMN d;",
    ),
    ["drops a column", "adds a column that must be filled and has no default"],
  );
  assert.deepEqual(whats("drop table if exists berths;"), ["drops a table"]);
});

test("reads nothing in a comment, a text or a name", () => {
  const sql = [
    "-- DROP TABLE berths; this once said ALTER TABLE vessels DROP COLUMN flag;",
    "/* ALTER TABLE vessels",
    "   DROP COLUMN flag; */",
    'UPDATE "notes" SET "body" = \'ALTER TABLE vessels DROP COLUMN flag; it\'\'s gone\' WHERE "id" = 1;',
    'UPDATE "notes" SET "body" = $text$DROP TABLE berths;$text$, "title" = $$DROP TABLE x$$;',
    'ALTER TABLE "DROP TABLE" ADD COLUMN "RENAME TO" text;',
    'CREATE TABLE "drop column" ("type" text NOT NULL);',
  ].join("\n");
  assert.deepEqual(findingsOf(sql), []);
  assert.deepEqual(
    statementsOf(sql).map(({ line }) => line),
    [4, 5, 6, 7],
  );
});

test("lets a statement answer for itself with a reason, and for no other statement", () => {
  const reason = "-- contract: the column left the schema in 0.9.1, and no release reads it since";
  assert.deepEqual(findingsOf(`${reason}\nALTER TABLE "vessels" DROP COLUMN "flag";`), []);
  assert.deepEqual(
    findingsOf(
      `ALTER TABLE "vessels" ADD COLUMN "a" text;--> statement-breakpoint\n${reason}\nALTER TABLE "vessels" DROP COLUMN "flag";`,
    ),
    [],
  );
  assert.deepEqual(
    findingsOf(
      'ALTER TABLE "vessels"\n  /* contract: nothing has written to this column since 0.9.1 took it out of use */\n  DROP COLUMN "flag";',
    ),
    [],
  );
  // The reason of one statement answers for that one alone.
  assert.deepEqual(
    findingsOf(
      `${reason}\nALTER TABLE "vessels" DROP COLUMN "flag";--> statement-breakpoint\nDROP TABLE "berths";`,
    ),
    [{ line: 3, what: "drops a table" }],
  );
  // A comment that is no reason answers for nothing.
  assert.deepEqual(whats('-- the flag is gone\nALTER TABLE "vessels" DROP COLUMN "flag";'), [
    "drops a column",
  ]);
  for (const empty of ["-- contract:", "-- contract: ok", "-- contract: safe to drop"]) {
    assert.deepEqual(
      whats(`${empty}\nALTER TABLE "vessels" DROP COLUMN "flag";`),
      ['says "contract:" and no reason beside it (drops a column)'],
      empty,
    );
  }
});

test("reads the files after the one the record names, in their order", () => {
  const files = ["0002_c.sql", "0000_a.sql", "0003_d.sql", "0001_b.sql"];
  assert.deepEqual(since(files, "0001_b.sql"), ["0002_c.sql", "0003_d.sql"]);
  assert.deepEqual(since(files, "0003_d.sql"), []);
  assert.equal(since(files, "0009_gone.sql"), undefined);
});

test("reads nothing before the release the promise begins with, and has no record until then", () => {
  const folders = { "a/migrations": ["0000_a.sql", "0001_b.sql"], "a/control": ["0000_c.sql"] };
  assert.deepEqual(readAt({ from: "0.9.0" }, "0.8.3", folders), { read: [] });
  assert.match(readAt({ from: "0.9.0", last: {} }, "0.8.3", folders).error, /not versioned yet/);
  assert.match(readAt({ from: "0.9.0" }, "0.9.0", folders).error, /--freeze/);
});

test("names the newest migration of each folder, and reads every file after it", () => {
  const folders = {
    "a/migrations": ["0001_b.sql", "0000_a.sql"],
    "a/control": ["0000_c.sql"],
    "a/later": [],
  };
  const record = frozenAt({ from: "0.9.0" }, folders);
  assert.deepEqual(record, {
    from: "0.9.0",
    last: { "a/migrations": "0001_b.sql", "a/control": "0000_c.sql" },
  });
  assert.deepEqual(readAt(record, "0.9.0", folders), { read: [] });
  const later = {
    "a/migrations": ["0002_d.sql", ...folders["a/migrations"]],
    "a/control": ["0000_c.sql"],
    "a/later": ["0000_e.sql"],
  };
  assert.deepEqual(readAt(record, "0.9.1", later), {
    read: ["a/migrations/0002_d.sql", "a/later/0000_e.sql"],
  });
  assert.match(readAt(record, "0.9.1", { ...later, "a/control": [] }).error, /no such file/);
});

test("holds the promise from the release it begins with", () => {
  for (const version of ["0.9.0", "0.9.1", "0.10.0", "1.0.0", "0.9.0-next.1"]) {
    assert.equal(promisedAt(version, "0.9.0"), true, version);
  }
  for (const version of ["0.8.3", "0.8.12", "0.1.0"]) {
    assert.equal(promisedAt(version, "0.9.0"), false, version);
  }
});
