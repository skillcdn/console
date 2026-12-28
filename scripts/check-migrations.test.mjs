// Holds the check of the migrations (scripts/check-migrations.mjs) to what it says: how it cuts
// a file into statements, what it knows to only add, what it refuses, what answers for a
// statement and when a break may come, and which files it reads as of which release.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-migrations.mjs";

const {
  breakFault,
  byVersion,
  findingsOf,
  nextVersion,
  nothingYet,
  orderOf,
  planOf,
  promisedAt,
  readingOf,
  recordAt,
  statementsOf,
  takenBy,
} = check;

const whats = (sql, context) => findingsOf(sql, context).map(({ what }) => what);
/** The kinds of what one statement takes, read as the first of its file. */
const kinds = (sql) => {
  const [{ text, bodies }] = statementsOf(sql);
  return takenBy(text, { bodies }).map(({ kind }) => kind);
};

test("passes what only adds, as drizzle-kit writes it", () => {
  const sql = [
    "CREATE TYPE \"public\".\"mooring\" AS ENUM('quay', 'buoy');--> statement-breakpoint",
    'CREATE TABLE "berths" (',
    '\t"id" uuid PRIMARY KEY NOT NULL,',
    '\t"vessel_id" uuid NOT NULL,',
    '\t"length" integer,',
    '\tCONSTRAINT "berths_length_check" CHECK ("berths"."length" > 0)',
    ");",
    "--> statement-breakpoint",
    'ALTER TABLE "vessels" ADD COLUMN "draught" integer;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD COLUMN "flag" text DEFAULT \'\' NOT NULL;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD COLUMN "berth_id" uuid;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD COLUMN "berth_number" bigint GENERATED ALWAYS AS IDENTITY NOT NULL;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD COLUMN "arrival" bigserial NOT NULL;--> statement-breakpoint',
    'ALTER TABLE "berths" ADD CONSTRAINT "berths_vessel_id_vessels_id_fk" FOREIGN KEY ("vessel_id") REFERENCES "public"."vessels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD CONSTRAINT "vessels_berth_id_berths_id_fk" FOREIGN KEY ("berth_id") REFERENCES "public"."berths"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint',
    'ALTER TABLE "vessels" ADD CONSTRAINT "vessels_flag_check" CHECK ("vessels"."flag" in (\'\', \'red\') and ("vessels"."draught" is null or "vessels"."draught" > 0));--> statement-breakpoint',
    'ALTER TABLE "vessels" ALTER COLUMN "tonnage" SET DEFAULT 4;--> statement-breakpoint',
    'ALTER TABLE "vessels" ALTER COLUMN "tonnage" DROP NOT NULL;--> statement-breakpoint',
    'CREATE INDEX "vessels_flag_idx" ON "vessels" USING btree ("flag");--> statement-breakpoint',
    'CREATE UNIQUE INDEX "vessels_berth_key" ON "vessels" USING btree ("harbour_id","berth_id") WHERE "vessels"."berth_id" is not null;--> statement-breakpoint',
    'CREATE UNIQUE INDEX "berths_vessel_key" ON "berths" USING btree ("vessel_id");--> statement-breakpoint',
    'ALTER TYPE "public"."mooring" ADD VALUE \'anchor\';--> statement-breakpoint',
    'INSERT INTO "berths" ("id", "vessel_id") SELECT gen_random_uuid(), "id" FROM "vessels";--> statement-breakpoint',
    'GRANT SELECT ON "berths" TO "harbour_reader";--> statement-breakpoint',
    "COMMENT ON TABLE \"berths\" IS 'where a vessel lies';",
  ].join("\n");
  assert.deepEqual(findingsOf(sql), []);
  assert.equal(readingOf(sql).statements, 19);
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
    'ALTER TABLE "vessels" DROP CONSTRAINT "vessels_old_check";',
    'DROP INDEX "vessels_old_idx";',
    'UPDATE "vessels" SET "flag" = \'none\' WHERE "flag" = \'\';',
  ].join("\n");
  assert.deepEqual(findingsOf(sql), [
    { line: 2, what: "drops a table" },
    { line: 3, what: "drops a column" },
    { line: 4, what: "adds a column that must be filled and has no default" },
    { line: 6, what: "makes a column one that must be filled" },
    { line: 7, what: "changes the type of a column" },
    { line: 8, what: "names a table, a column or a constraint anew" },
    { line: 9, what: "names a table, a column or a constraint anew" },
    { line: 10, what: "takes the default from a column" },
    { line: 11, what: "drops a constraint" },
    { line: 12, what: "drops what a release before may use (DROP INDEX)" },
    { line: 13, what: "changes rows" },
  ]);
});

test("says of each statement that does not only add which kind of answer it needs", () => {
  const cases = {
    takes: [
      'Drop\n  taBle\n "public"."berths";',
      'DROP SCHEMA "harbour" CASCADE;',
      'DROP TYPE "mooring";',
      "DROP FUNCTION moor();",
      "DROP TRIGGER moor ON vessels;",
      "DROP VIEW moored;",
      "DROP MATERIALIZED VIEW moored;",
      "DROP SEQUENCE berth_numbers;",
      "DROP EXTENSION pg_trgm CASCADE;",
      "DROP OWNED BY harbour;",
      'TRUNCATE "vessels";',
      'TRUNCATE TABLE "vessels" CASCADE;',
      'DELETE FROM "vessels";',
      'ALTER TABLE "vessels" SET SCHEMA "away";',
      'ALTER TABLE "vessels" ALTER COLUMN "flag" SET GENERATED ALWAYS;',
      'ALTER TABLE "vessels" ALTER COLUMN "flag" DROP IDENTITY;',
      "ALTER TABLE vessels DROP identity;",
      'ALTER TABLE "vessels" * DROP COLUMN "flag";',
      'ALTER TABLE "harbour" . "vessels" DROP COLUMN "flag";',
      'ALTER TABLE "vessels" ADD COLUMN "owner_id" uuid NOT NULL REFERENCES "owners"("id") ON DELETE SET DEFAULT;',
      'ALTER TABLE "vessels" ADD COLUMN "owner_id" uuid PRIMARY KEY;',
      'ALTER TABLE "vessels" ADD COLUMN "owner_id" uuid DEFAULT NULL NOT NULL;',
      'ALTER TABLE "vessels" ADD CONSTRAINT "vessels_pkey" PRIMARY KEY ("id");',
      "ALTER TYPE \"mooring\" RENAME VALUE 'quay' TO 'wharf';",
      'ALTER TYPE "mooring" RENAME TO "lying";',
      'ALTER VIEW "moored" RENAME TO "lying";',
      'ALTER INDEX "vessels_flag_idx" RENAME TO "vessels_by_flag_idx";',
      'ALTER SEQUENCE "berth_numbers" SET SCHEMA "away";',
      'REVOKE ALL ON "vessels" FROM harbour;',
      'WITH gone AS (DELETE FROM "vessels" RETURNING *) SELECT 1;',
      'CREATE TABLE "wrecks" AS WITH gone AS (DELETE FROM "vessels" RETURNING *) SELECT * FROM gone;',
    ],
    rows: [
      'UPDATE "vessels" SET "flag" = \'\';',
      'INSERT INTO "vessels" ("id") VALUES (1) ON CONFLICT ("id") DO UPDATE SET "flag" = excluded."flag";',
      'WITH moved AS (UPDATE "vessels" SET "berth_id" = NULL RETURNING "id") INSERT INTO "log" SELECT "id" FROM moved;',
      'MERGE INTO "vessels" v USING "arrivals" a ON v.id = a.id WHEN NOT MATCHED THEN INSERT VALUES (a.id);',
    ],
    unread: [
      "DO 'BEGIN DROP TABLE berths; END';",
      "DO $$ BEGIN EXECUTE 'DROP TABLE berths'; END $$;",
      "DO $$ BEGIN PERFORM scuttle(); END $$;",
      "DO $$ DECLARE gone int; BEGIN gone := 1; END $$;",
      "DO LANGUAGE plpython3u $$ plpy.execute('DROP TABLE berths') $$;",
      "DO LANGUAGE pltcl $$ return $$;",
      "DO $$ return $$ LANGUAGE pltcl;",
      "DO $one$ BEGIN NULL; END $one$ $two$ x $two$;",
      "CREATE FUNCTION scuttle() RETURNS void LANGUAGE sql AS $$ DROP TABLE berths $$;",
      "CREATE FUNCTION scuttle() RETURNS void LANGUAGE sql AS 'DROP TABLE berths';",
      "CREATE OR REPLACE VIEW moored AS SELECT 1;",
      'CREATE TRIGGER moor BEFORE UPDATE ON "vessels" FOR EACH ROW EXECUTE FUNCTION moor();',
      'CREATE RULE quiet AS ON DELETE TO "vessels" DO INSTEAD NOTHING;',
      'CREATE TABLE "wrecks" () INHERITS ("vessels");',
      'CREATE TABLE "vessels_2027" PARTITION OF "vessels" FOR VALUES IN (2027);',
      'CREATE TEMP TABLE "scratch" ("id" uuid);',
      "SELECT scuttle();",
      'WITH lying AS (SELECT * FROM "vessels") SELECT scuttle() FROM lying;',
      "CALL scuttle();",
      "EXECUTE scuttle;",
      'ALTER TABLE "vessels" ENABLE ROW LEVEL SECURITY;',
      "ALTER TABLE ALL IN TABLESPACE a SET TABLESPACE b;",
      'ALTER FOREIGN TABLE "vessels" DROP COLUMN "flag";',
      'ALTER SEQUENCE "berth_numbers" RESTART;',
      "ALTER DEFAULT PRIVILEGES REVOKE ALL ON TABLES FROM harbour;",
      "SET search_path TO away;",
      'COPY "vessels" FROM STDIN;',
      'LOCK TABLE "vessels";',
    ],
  };
  for (const [kind, statements] of Object.entries(cases)) {
    for (const sql of statements) {
      assert.deepEqual([...new Set(kinds(sql))], [kind], sql);
    }
  }
  // A statement that does both needs both answers.
  assert.deepEqual(
    kinds('MERGE INTO "vessels" v USING "wrecks" w ON v.id = w.id WHEN MATCHED THEN DELETE;'),
    ["takes", "rows"],
  );
});

test("reads a statement written by hand: no quotes, no COLUMN, small letters, several at once", () => {
  assert.deepEqual(whats("alter table vessels drop flag;"), ["drops a column"]);
  assert.deepEqual(whats("alter table if exists only vessels drop if exists flag cascade;"), [
    "drops a column",
  ]);
  assert.deepEqual(whats("ALTER TABLE vessels RENAME flag TO ensign;"), [
    "names a table, a column or a constraint anew",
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
    [
      "adds a column that must be filled and has no default",
      "drops a constraint",
      "drops a column",
    ],
  );
  assert.deepEqual(whats("drop table if exists berths;"), ["drops a table"]);
});

test("reads nothing in a comment, a text or a name", () => {
  const sql = [
    "-- DROP TABLE berths; this once said ALTER TABLE vessels DROP COLUMN flag;",
    "/* ALTER TABLE vessels",
    "   DROP COLUMN flag; */",
    "INSERT INTO \"notes\" (\"body\") VALUES ('ALTER TABLE vessels DROP COLUMN flag; it''s gone');",
    'INSERT INTO "notes" ("body", "title") VALUES ($text$DROP TABLE berths;$text$, \'DROP TABLE x\');',
    'ALTER TABLE "DROP TABLE" ADD COLUMN "RENAME TO" text;',
    'CREATE TABLE "drop column" ("type" text NOT NULL, "update" text, "delete" text);',
  ].join("\n");
  assert.deepEqual(
    statementsOf(sql).map(({ line }) => line),
    [4, 5, 6, 7],
  );
  // The text between dollar marks is a body the check does not read; nothing else is found.
  assert.deepEqual(findingsOf(sql), [
    { line: 5, what: "holds a body the check does not read (INSERT INTO)" },
  ]);
});

test("ends a text where PostgreSQL ends it: behind an E, between tagged dollar marks, in a nested comment", () => {
  // Behind an E the backslash guards the quote, and the text runs on to the next one.
  const guarded = statementsOf(
    "INSERT INTO t VALUES (E'it\\'s'); ALTER TABLE t DROP COLUMN c; INSERT INTO t VALUES ('x');",
  );
  assert.deepEqual(
    guarded.map(({ text }) => text),
    ["INSERT INTO t VALUES (E'')", "ALTER TABLE t DROP COLUMN c", "INSERT INTO t VALUES ('')"],
  );
  // Without the E a backslash is a letter like any other.
  assert.deepEqual(
    statementsOf("INSERT INTO t VALUES ('a\\'); DROP TABLE t;").map(({ text }) => text),
    ["INSERT INTO t VALUES ('')", "DROP TABLE t"],
  );
  // A name that ends in e is no E before a text.
  assert.deepEqual(
    statementsOf("SELECT name'\\'; DROP TABLE t;").map(({ text }) => text),
    ["SELECT name''", "DROP TABLE t"],
  );
  // A tag may hold a figure, and only the same tag ends the text.
  const tagged = statementsOf("INSERT INTO t VALUES ($b1$ a $$ b $b2$ c; $b1$); DROP TABLE t;");
  assert.deepEqual(
    tagged.map(({ text, bodies }) => [text, bodies]),
    [
      ["INSERT INTO t VALUES ('')", [" a $$ b $b2$ c; "]],
      ["DROP TABLE t", []],
    ],
  );
  // What numbers a parameter opens no text.
  assert.deepEqual(
    statementsOf("PREPARE p AS SELECT $1, $2; DROP TABLE t;").map(({ text }) => text),
    ["PREPARE p AS SELECT $1, $2", "DROP TABLE t"],
  );
  // A comment in a comment ends with its own mark, and the outer one goes on.
  assert.deepEqual(whats("/* a /* b */ DROP TABLE x; */ ALTER TABLE t DROP COLUMN c;"), [
    "drops a column",
  ]);
  assert.deepEqual(
    statementsOf("/* a /* b */ c */ ALTER TABLE t DROP COLUMN c;").map(({ text }) => text),
    ["ALTER TABLE t DROP COLUMN c"],
  );
});

test("refuses a file that ends inside a comment, a text or a name", () => {
  assert.deepEqual(whats("CREATE TABLE a (id int); /* DROP TABLE b;"), [
    "holds a comment that does not end",
  ]);
  assert.deepEqual(whats("INSERT INTO a VALUES ('x); DROP TABLE b;"), [
    "holds a text that does not end",
  ]);
  assert.deepEqual(whats('CREATE TABLE "a (id int); DROP TABLE b;'), [
    "holds a name that does not end",
  ]);
  assert.deepEqual(whats("INSERT INTO a VALUES ($x$ ); DROP TABLE b;"), [
    "holds a text between dollar marks that does not end",
  ]);
});

test("cuts a file where the migrator cuts it, wherever the mark stands", () => {
  // The migrator sends what follows the mark as a statement of its own, a comment before it or not.
  assert.deepEqual(whats('-- only a note --> statement-breakpoint DROP TABLE "berths";'), [
    "drops a table",
  ]);
  // No semicolon is needed where the mark ends a statement.
  assert.deepEqual(
    statementsOf(
      'ALTER TABLE "vessels" ADD COLUMN "a" int\n--> statement-breakpoint\nDROP TABLE "berths"',
    ).map(({ text, line }) => [text, line]),
    [
      ['ALTER TABLE "q_vessels" ADD COLUMN "q_a" int', 1],
      ['DROP TABLE "q_berths"', 3],
    ],
  );
  // A text the mark cuts in two is two statements that do not end.
  assert.deepEqual(whats("INSERT INTO a VALUES ('--> statement-breakpoint');"), [
    "holds a text that does not end",
    "holds a text that does not end",
  ]);
});

test("keeps a name itself under the spelling it reads it by", () => {
  // Two names that differ in what is no letter are two names, in a schema of their own or not.
  const sql = [
    'CREATE TABLE "lying at" ("id" uuid);',
    'ALTER TABLE "lying_at" DROP COLUMN "flag";',
    'ALTER TABLE "lying at" DROP COLUMN "flag";',
    'CREATE TABLE "harbour"."vessels" ("id" uuid);',
    'ALTER TABLE "vessels" DROP COLUMN "flag";',
    'ALTER TABLE "public"."vessels" DROP COLUMN "flag";',
    'ALTER TABLE "harbour"."vessels" DROP COLUMN "flag";',
    "CREATE TABLE Tugs (id uuid);",
    'ALTER TABLE "Tugs" DROP COLUMN flag;',
    'ALTER TABLE tugs DROP COLUMN flag, DROP COLUMN "other";',
    'ALTER TABLE public."tugs" DROP COLUMN flag;',
  ].join("\n");
  assert.deepEqual(
    findingsOf(sql).map(({ line }) => line),
    [2, 5, 6, 9],
  );
  assert.deepEqual(whats('ALTER TABLE "lying at" SET (fillfactor = 70);'), [
    "changes a table in a way the check does not know (SET (FILLFACTOR =)",
  ]);
  assert.deepEqual(whats('ALTER POLICY "lying at" ON vessels USING (true);'), [
    "is no statement the check knows to only add (ALTER POLICY)",
  ]);
  assert.deepEqual(whats('DROP POLICY "lying_at x" ON vessels;'), [
    "drops what a release before may use (DROP POLICY)",
  ]);
});

test("takes what a release made as its own to change, and nothing a release before may have", () => {
  // A table the migration makes is changed freely behind its making, and not before it.
  const sql = [
    'ALTER TABLE "berths" DROP COLUMN "length";',
    'CREATE TABLE "berths" ("id" uuid PRIMARY KEY NOT NULL, "length" integer);',
    'ALTER TABLE "berths" DROP COLUMN "length";',
    'ALTER TABLE "berths" ADD CONSTRAINT "berths_id_check" CHECK ("id" IS NOT NULL);',
    'CREATE UNIQUE INDEX "berths_id_key" ON "berths" ("id");',
  ].join("\n");
  assert.deepEqual(findingsOf(sql), [{ line: 1, what: "drops a column" }]);
  // A table that may have been there is no table the release made.
  assert.deepEqual(
    whats(
      'CREATE TABLE IF NOT EXISTS "vessels" ("id" uuid);\nALTER TABLE "vessels" DROP COLUMN "flag";',
    ),
    ["drops a column"],
  );
  // What a block makes it may not have made.
  assert.deepEqual(
    whats(
      'DO $$ BEGIN CREATE TABLE "berths" ("id" uuid); END $$;\nALTER TABLE "berths" DROP COLUMN "length";',
    ),
    ["drops a column"],
  );
  // What one migration of a release made, the next of that release may change; another release's may not.
  const made = nothingYet();
  assert.deepEqual(
    findingsOf('CREATE TABLE "berths" ("id" uuid, "length" integer);', { made }),
    [],
  );
  assert.deepEqual(findingsOf('ALTER TABLE "berths" DROP COLUMN "length";', { made }), []);
  assert.deepEqual(whats('ALTER TABLE "berths" DROP COLUMN "length";', { made: nothingYet() }), [
    "drops a column",
  ]);
});

test("passes a constraint over nothing but the columns the release adds, and no other", () => {
  const added = [
    'ALTER TABLE "vessels" ADD COLUMN "flag" text DEFAULT \'red\' NOT NULL;',
    'ALTER TABLE "vessels" ADD COLUMN "draught" integer;',
    'ALTER TABLE "vessels" ADD COLUMN IF NOT EXISTS "beam" integer;',
  ].join("\n");
  const after = (statement) => whats(`${added}\n${statement}`);
  const bound = ["adds a constraint over what a release before writes"];
  // The release before writes neither column: no row of its own can break the constraint.
  assert.deepEqual(
    after(
      'ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK ("vessels"."flag" in (\'red\', \'blue\'));',
    ),
    [],
  );
  assert.deepEqual(
    after(
      'ALTER TABLE "vessels" ADD CHECK (("draught" is null)::int + (lower("public"."vessels"."flag") = \'red\')::int > 0) NOT VALID;',
    ),
    [],
  );
  assert.deepEqual(
    after(
      'ALTER TABLE "vessels" ADD CONSTRAINT "c" FOREIGN KEY ("draught") REFERENCES "depths"("id");',
    ),
    [],
  );
  // A column the release before writes is in it.
  assert.deepEqual(
    after(
      'ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK ("flag" = \'red\' or "name" is not null);',
    ),
    bound,
  );
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK (name is not null);'),
    bound,
  );
  assert.deepEqual(
    after(
      'ALTER TABLE "vessels" ADD CONSTRAINT "c" FOREIGN KEY ("draught", "owner_id") REFERENCES "depths"("a", "b");',
    ),
    bound,
  );
  // A column that may have been there, and a column of that name in another table.
  assert.deepEqual(after('ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK ("beam" > 0);'), bound);
  assert.deepEqual(
    after('ALTER TABLE "berths" ADD CONSTRAINT "c" CHECK ("flag" = \'red\');'),
    bound,
  );
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK ("berths"."flag" = \'red\');'),
    bound,
  );
  // What the check does not know: a function, a word that may name a column.
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK (seaworthy("flag"));'),
    bound,
  );
  // A function that goes by the name of a column the release adds is a function.
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK (draught("flag") > 0);'),
    bound,
  );
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK ("harbour"."seaworthy"("flag"));'),
    bound,
  );
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK ("draught" between 1 and 9);'),
    bound,
  );
  assert.deepEqual(
    after(
      'ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK ("flag" = \'red\') NO INHERIT DEFERRABLE;',
    ),
    bound,
  );
  // The kinds of constraint that bind every row.
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" PRIMARY KEY ("draught");'),
    bound,
  );
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" EXCLUDE USING gist ("draught" WITH =);'),
    bound,
  );
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "c" UNIQUE USING INDEX "i";'),
    bound,
  );
  assert.deepEqual(after('ALTER TABLE "vessels" ADD CONSTRAINT "c" NOT NULL "draught";'), bound);
  // Written with the column it comes with.
  assert.deepEqual(
    whats('ALTER TABLE "vessels" ADD COLUMN "keel" integer CHECK ("keel" > 0);'),
    [],
  );
  assert.deepEqual(
    whats('ALTER TABLE "vessels" ADD COLUMN "keel" integer CHECK ("keel" > "beam");'),
    bound,
  );
});

test("passes a unique index only where a row the release before writes holds nothing in it", () => {
  const added = [
    'ALTER TABLE "vessels" ADD COLUMN "call_sign" text;',
    'ALTER TABLE "vessels" ADD COLUMN "flag" text DEFAULT \'red\' NOT NULL;',
  ].join("\n");
  const after = (statement) => whats(`${added}\n${statement}`);
  const index = ["adds a unique index over what a release before writes"];
  const constraint = ["adds a constraint over what a release before writes"];
  assert.deepEqual(
    after(
      'CREATE UNIQUE INDEX "k" ON "vessels" USING btree ("harbour_id","call_sign" text_pattern_ops);',
    ),
    [],
  );
  assert.deepEqual(
    after(
      'CREATE UNIQUE INDEX IF NOT EXISTS "k" ON "vessels" ("call_sign") WHERE "call_sign" is not null;',
    ),
    [],
  );
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "k" UNIQUE ("harbour_id", "call_sign");'),
    [],
  );
  // Every row the release before writes holds the same flag, and nothing it writes is kept out by a column of its own.
  assert.deepEqual(after('CREATE UNIQUE INDEX "k" ON "vessels" ("flag");'), index);
  assert.deepEqual(after('CREATE UNIQUE INDEX "k" ON "vessels" ("harbour_id","name");'), index);
  assert.deepEqual(after('CREATE UNIQUE INDEX "k" ON "vessels" (lower("call_sign"));'), index);
  assert.deepEqual(
    after('CREATE UNIQUE INDEX "k" ON "vessels" ("call_sign") NULLS NOT DISTINCT;'),
    index,
  );
  assert.deepEqual(after('CREATE UNIQUE INDEX "k" ON "berths" ("call_sign");'), index);
  assert.deepEqual(after('ALTER TABLE "vessels" ADD CONSTRAINT "k" UNIQUE ("flag");'), constraint);
  assert.deepEqual(
    after('ALTER TABLE "vessels" ADD CONSTRAINT "k" UNIQUE NULLS NOT DISTINCT ("call_sign");'),
    constraint,
  );
  // A default given later fills the column for the release before too.
  assert.deepEqual(
    after(
      'ALTER TABLE "vessels" ALTER COLUMN "call_sign" SET DEFAULT \'none\';\nCREATE UNIQUE INDEX "k" ON "vessels" ("call_sign");',
    ),
    index,
  );
  // Written with the column: one value for every row cannot differ from row to row.
  assert.deepEqual(whats('ALTER TABLE "vessels" ADD COLUMN "hull" text UNIQUE;'), []);
  assert.deepEqual(
    whats('ALTER TABLE "vessels" ADD COLUMN "hull" uuid DEFAULT gen_random_uuid() UNIQUE;'),
    [],
  );
  assert.deepEqual(whats('ALTER TABLE "vessels" ADD COLUMN "hull" text DEFAULT \'none\' UNIQUE;'), [
    "adds a column that must differ from row to row and gives every row the same",
  ]);
  // An index that is not unique binds nobody.
  assert.deepEqual(whats('CREATE INDEX CONCURRENTLY "k" ON ONLY "vessels" ("name");'), []);
});

test("reads a block statement by statement, and refuses what it cannot read in one", () => {
  assert.deepEqual(whats('DO $$ BEGIN ALTER TABLE "vessels" DROP COLUMN "flag"; END $$;'), [
    "drops a column",
  ]);
  assert.deepEqual(whats('DO $body$ BEGIN DROP TABLE "berths"; END $body$;'), ["drops a table"]);
  assert.deepEqual(
    whats(
      "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'mooring') THEN CREATE TYPE \"mooring\" AS ENUM ('quay'); END IF; END $$ LANGUAGE plpgsql;",
    ),
    ["decides by a question the check does not read"],
  );
  assert.deepEqual(
    whats(
      'DO $$ BEGIN IF ready THEN CREATE TABLE "berths" ("id" uuid); ELSE DELETE FROM "vessels"; END IF; EXCEPTION WHEN undefined_table THEN NULL; END $$;',
    ),
    ["deletes rows"],
  );
  assert.deepEqual(whats("DO $$ BEGIN RAISE NOTICE 'nothing to do'; RETURN; END $$;"), []);
  assert.deepEqual(whats("DO $$ BEGIN INSERT INTO a VALUES ('x); END $$;"), [
    "holds a text that does not end",
  ]);
});

test("lets a statement answer for itself with a reason, and for no other statement", () => {
  const contract =
    "-- contract: since 0.9.1, no release reads the column, which left the schema then";
  const backfill =
    "-- backfill: every vessel gets the flag its harbour flies, which stays where it was";
  assert.deepEqual(findingsOf(`${contract}\nALTER TABLE "vessels" DROP COLUMN "flag";`), []);
  assert.deepEqual(findingsOf(`${backfill}\nUPDATE "vessels" SET "flag" = 'red';`), []);
  assert.deepEqual(
    findingsOf(
      `ALTER TABLE "vessels" ADD COLUMN "a" text;--> statement-breakpoint\n${contract}\nALTER TABLE "vessels" DROP COLUMN "flag";`,
    ),
    [],
  );
  assert.deepEqual(
    findingsOf(
      'ALTER TABLE "vessels"\n  /* contract: since 0.9.1 nothing has written to this column, which went out of use */\n  DROP COLUMN "flag";',
    ),
    [],
  );
  // An answer runs on over the comments behind it.
  assert.deepEqual(
    findingsOf(
      '-- contract: since 0.9.1,\n-- no release reads the column:\n-- it left the schema then\nALTER TABLE "vessels" DROP COLUMN "flag";',
    ),
    [],
  );
  // The answer of one statement answers for that one alone.
  assert.deepEqual(
    findingsOf(
      `${contract}\nALTER TABLE "vessels" DROP COLUMN "flag";--> statement-breakpoint\nDROP TABLE "berths";`,
    ),
    [{ line: 3, what: "drops a table" }],
  );
  // Written behind a statement, on its line, it answers for neither that one nor the next.
  assert.deepEqual(findingsOf(`DROP TABLE "a"; ${contract}\nDROP TABLE "b";`), [
    { line: 1, what: "drops a table" },
    { line: 2, what: "drops a table" },
  ]);
  // Each kind has its own answer: what changes rows is no break, and a break is no backfill.
  assert.deepEqual(whats(`${contract}\nUPDATE "vessels" SET "flag" = 'red';`), ["changes rows"]);
  assert.deepEqual(whats(`${backfill}\nALTER TABLE "vessels" DROP COLUMN "flag";`), [
    "drops a column",
  ]);
  assert.deepEqual(
    whats(`${backfill}\nWITH gone AS (DELETE FROM "a" RETURNING *) UPDATE "b" SET "c" = 1;`),
    ["deletes rows"],
  );
  // What the check cannot read is answered for by either, as what it is.
  assert.deepEqual(whats(`${backfill}\nSELECT fill_flags();`), []);
  assert.deepEqual(whats(`${contract}\nSELECT scuttle();`), []);
  // A comment that is no answer answers for nothing, and neither does one inside a text.
  assert.deepEqual(whats('-- the flag is gone\nALTER TABLE "vessels" DROP COLUMN "flag";'), [
    "drops a column",
  ]);
  assert.deepEqual(
    whats(`DO $$ BEGIN\n${contract}\nALTER TABLE "vessels" DROP COLUMN "flag"; END $$;`),
    ["drops a column"],
  );
  assert.deepEqual(
    readingOf(`${backfill}\nUPDATE "a" SET "b" = 1;\n${contract}\nDROP TABLE "a";`).answered,
    {
      backfill: 1,
      contract: 1,
    },
  );
});

test("takes no answer that says too little", () => {
  const drop = 'ALTER TABLE "vessels" DROP COLUMN "flag";';
  for (const said of [
    "-- contract:",
    "-- contract: ok",
    "-- contract: xxxxxxxxxxxxxxxxxxxx",
    "-- contract: no release reads the column any more, it is safe to drop",
    "-- contract: 0.9.0 still reads it, sorry about that one",
    "-- contract: since 0.9, no release reads the column any more",
    "-- contract: since 0.9.0, gone",
  ]) {
    assert.deepEqual(
      whats(`${said}\n${drop}`),
      ['says "contract:" and not "since <release>, <reason>" beside it (drops a column)'],
      said,
    );
  }
  for (const said of ["-- backfill:", "-- backfill: ok", "-- backfill: xxxxxxxxxxxxxxxxxxxxxxxx"]) {
    assert.deepEqual(
      whats(`${said}\nUPDATE "vessels" SET "flag" = 'red';`),
      ['says "backfill:" and no reason beside it (changes rows)'],
      said,
    );
  }
});

test("lets a break come only with the first release of a line", () => {
  // Within a line every migration only adds, whatever its answer says.
  assert.match(breakFault("0.9.0", "0.9.4", "0.9.3"), /only with the first release of a line/);
  assert.match(breakFault("0.9.0", "0.10.1", "0.10.0"), /only with the first release of a line/);
  assert.match(breakFault("0.8.0", "0.9.1", "0.9.0"), /only with the first release of a line/);
  assert.equal(breakFault("0.9.0", "0.10.0", "0.9.3"), undefined);
  assert.equal(breakFault("0.8.2", "0.10.0", "0.9.3"), undefined);
  assert.equal(breakFault("0.12.0", "1.0.0", "0.12.5"), undefined);
});

test("lets a break take only what no release of the line before needs", () => {
  // The release it names is the first of the line before at the latest.
  assert.match(breakFault("0.9.1", "0.10.0", "0.9.3"), /0\.9\.0 at the latest/);
  assert.match(breakFault("0.10.0", "0.10.0", "0.9.3"), /0\.9\.0 at the latest/);
  assert.match(breakFault("0.12.1", "1.0.0", "0.12.5"), /0\.12\.0 at the latest/);
  // And one that was made, where the releases are known.
  const known = ["0.9.3", "0.9.0", "0.8.3"];
  assert.equal(breakFault("0.8.3", "0.10.0", "0.9.3", known), undefined);
  assert.equal(breakFault("0.9.0", "0.10.0", "0.9.3", known), undefined);
  assert.match(breakFault("0.8.9", "0.10.0", "0.9.3", known), /no release has that number/);
});

test("holds a migration's breaks to the release the migration is of", () => {
  const sql =
    '-- contract: since 0.9.0, no release reads the column, which left the schema then\nALTER TABLE "vessels" DROP COLUMN "flag";';
  const at = (release, before) => whats(sql, { release, before, known: ["0.9.0", "0.9.3"] });
  assert.deepEqual(at("0.10.0", "0.9.3"), []);
  assert.deepEqual(at("0.9.4", "0.9.3"), [
    "is answered for as a break, and a break comes only with the first release of a line, which 0.9.4 is not (drops a column)",
  ]);
  assert.deepEqual(whats(sql.replace("0.9.0", "0.9.2"), { release: "0.10.0", before: "0.9.3" }), [
    "names 0.9.2, and the first release of a line takes only what no release of the line before needs: 0.9.0 at the latest (drops a column)",
  ]);
  // A backfill comes with any release.
  const fill =
    '-- backfill: every vessel gets the flag its harbour flies, which stays where it was\nUPDATE "vessels" SET "flag" = \'red\';';
  assert.deepEqual(whats(fill, { release: "0.9.4", before: "0.9.3" }), []);
});

test("reads the migrations in the order their journal runs them", () => {
  const entries = [
    { idx: 1, tag: "0001_b" },
    { idx: 0, tag: "0000_a" },
    { idx: 2, tag: "0000_late" },
  ];
  assert.deepEqual(orderOf(entries, ["0000_late.sql", "0001_b.sql", "0000_a.sql"]), {
    files: ["0000_a.sql", "0001_b.sql", "0000_late.sql"],
  });
  assert.match(orderOf(entries, ["0000_a.sql", "0001_b.sql"]).error, /has no 0000_late\.sql/);
  assert.match(
    orderOf(entries, ["0000_a.sql", "0001_b.sql", "0000_late.sql", "0002_stray.sql"]).error,
    /0002_stray\.sql, which its journal does not name/,
  );
});

test("reads nothing before the release the promise begins with, and has no record until then", () => {
  const folders = { "a/migrations": ["0000_a.sql", "0001_b.sql"], "a/control": ["0000_c.sql"] };
  assert.deepEqual(planOf({ from: "0.9.0" }, "0.8.3", folders, "minor"), { read: [] });
  assert.match(
    planOf({ from: "0.9.0", releases: { "0.8.3": {} } }, "0.8.3", folders).error,
    /not versioned yet/,
  );
  assert.match(planOf({ from: "0.9.0" }, "0.9.0", folders).error, /--record/);
});

test("writes down the last migration of each folder for a release, and reads every one after those of the first", () => {
  const folders = {
    "a/migrations": ["0000_a.sql", "0001_b.sql"],
    "a/control": ["0000_c.sql"],
    "a/later": [],
  };
  const first = recordAt({ from: "0.9.0" }, "0.9.0", folders);
  assert.deepEqual(first, {
    from: "0.9.0",
    releases: { "0.9.0": { "a/migrations": "0001_b.sql", "a/control": "0000_c.sql" } },
  });
  assert.deepEqual(planOf(first, "0.9.0", folders), { read: [] });
  // What comes behind the last release written down is of the release the pending changesets make.
  const grown = {
    "a/migrations": [...folders["a/migrations"], "0002_d.sql"],
    "a/control": ["0000_c.sql"],
    "a/later": ["0000_e.sql"],
  };
  const pending = (bump) =>
    planOf(first, "0.9.0", grown, bump).read.map(({ path, release, before }) => [
      path,
      release,
      before,
    ]);
  assert.deepEqual(pending(undefined), [
    ["a/migrations/0002_d.sql", "0.9.1", "0.9.0"],
    ["a/later/0000_e.sql", "0.9.1", "0.9.0"],
  ]);
  assert.deepEqual(pending("patch")[0], ["a/migrations/0002_d.sql", "0.9.1", "0.9.0"]);
  assert.deepEqual(pending("minor")[0], ["a/migrations/0002_d.sql", "0.10.0", "0.9.0"]);
  assert.deepEqual(pending("major")[0], ["a/migrations/0002_d.sql", "1.0.0", "0.9.0"]);
  // A release written down keeps its migrations, each read as of that release.
  const second = recordAt(first, "0.9.1", grown);
  const third = recordAt(second, "0.10.0", {
    ...grown,
    "a/migrations": [...grown["a/migrations"], "0003_f.sql"],
  });
  const later = {
    "a/migrations": [...grown["a/migrations"], "0003_f.sql", "0000_named_low.sql"],
    "a/control": ["0000_c.sql"],
    "a/later": ["0000_e.sql"],
  };
  assert.deepEqual(planOf(third, "0.10.0", later, "patch").read, [
    { path: "a/migrations/0002_d.sql", folder: "a/migrations", release: "0.9.1", before: "0.9.0" },
    { path: "a/migrations/0003_f.sql", folder: "a/migrations", release: "0.10.0", before: "0.9.1" },
    {
      path: "a/migrations/0000_named_low.sql",
      folder: "a/migrations",
      release: "0.10.1",
      before: "0.10.0",
    },
    { path: "a/later/0000_e.sql", folder: "a/later", release: "0.9.1", before: "0.9.0" },
  ]);
});

test("refuses a record that cannot say which migrations a release holds", () => {
  const folders = { "a/migrations": ["0000_a.sql", "0001_b.sql", "0002_c.sql"] };
  const record = (releases) => ({ from: "0.9.0", releases });
  const last = (file) => ({ "a/migrations": file });
  assert.match(
    planOf(record({ "0.9.0": last("0009_gone.sql") }), "0.9.0", folders).error,
    /names 0009_gone\.sql as the last of 0\.9\.0/,
  );
  assert.match(
    planOf(record({ "0.9.0": last("0001_b.sql"), "0.9.1": last("0000_a.sql") }), "0.9.1", folders)
      .error,
    /names 0000_a\.sql as the last of 0\.9\.1/,
  );
  // A record that begins behind the promise would leave a release's migrations unread.
  assert.match(
    planOf(record({ "0.9.1": last("0001_b.sql") }), "0.9.1", folders).error,
    /every release from 0\.9\.0 to 0\.9\.1/,
  );
  assert.match(
    planOf(record({ "0.9.0": last("0000_a.sql"), "0.9.2": last("0001_b.sql") }), "0.9.1", folders)
      .error,
    /does not name the migrations of 0\.9\.1/,
  );
  assert.match(
    planOf(
      record({
        "0.9.0": last("0000_a.sql"),
        "0.9.1": last("0001_b.sql"),
        "0.9.2": last("0001_b.sql"),
      }),
      "0.9.1",
      folders,
    ).error,
    /every release from 0\.9\.0 to 0\.9\.1/,
  );
});

test("knows which release follows, and which of two is the later", () => {
  assert.equal(nextVersion("0.9.3", undefined), "0.9.4");
  assert.equal(nextVersion("0.9.3", "patch"), "0.9.4");
  assert.equal(nextVersion("0.9.3", "minor"), "0.10.0");
  assert.equal(nextVersion("0.9.3", "major"), "1.0.0");
  assert.deepEqual(["0.10.0", "0.9.0", "0.9.10", "0.9.2"].sort(byVersion), [
    "0.9.0",
    "0.9.2",
    "0.9.10",
    "0.10.0",
  ]);
});

test("holds the promise from the release it begins with", () => {
  for (const version of ["0.9.0", "0.9.1", "0.10.0", "1.0.0", "0.9.0-next.1"]) {
    assert.equal(promisedAt(version, "0.9.0"), true, version);
  }
  for (const version of ["0.8.3", "0.8.12", "0.1.0"]) {
    assert.equal(promisedAt(version, "0.9.0"), false, version);
  }
});
