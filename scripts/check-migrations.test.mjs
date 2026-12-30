// Holds the check of the migrations (scripts/check-migrations.mjs) to what it says: how it cuts
// a file into statements, what it knows to be harmless to a release before, that it refuses all
// else, what answers for a statement and when a break may come, and which files it reads as of
// which release.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-migrations.mjs";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { nothingYet, schemaOf, statementsOf, takenBy } from "./sql-statements.mjs";

const {
  breakFault,
  byVersion,
  findingsOf,
  nextVersion,
  orderOf,
  planOf,
  promisedAt,
  readingOf,
  recordAt,
} = check;

/** The columns of the tables below that every release has, so that an index over them is held to what it says and not to their length. */
const schema = schemaOf([
  'CREATE TABLE "vessels" ("id" uuid, "harbour_id" uuid, "berth_id" uuid, "name" varchar(80), "beam" int, "log" text);',
  "CREATE TABLE tasks (id uuid, project_id uuid, state varchar(20), title varchar(200), body text, weight int, made_on date, data jsonb, kinds text[], pins uuid[]);",
  "CREATE TABLE berths (id uuid, length int, call_sign varchar(9));",
]);
const copied = () => new Map([...schema].map(([name, columns]) => [name, new Map(columns)]));
const read = (sql, context) => findingsOf(sql, { schema: copied(), ...context });
const whats = (sql, context) => read(sql, context).map(({ what }) => what);
/** The kinds of what one statement takes, read as the first of its file. */
const kinds = (sql) => {
  const [{ text, bodies }] = statementsOf(sql);
  return takenBy(text, { bodies, schema }).map(({ kind }) => kind);
};

/** What the check says of a constraint over new columns that the row of a release before fails, and of one it cannot tell of. */
const FAILS =
  "adds a check that the row of a release before fails, which leaves the new column empty or at its default";
const UNSURE =
  "adds a check, and cannot tell that the row of a release before passes it, which leaves the new column empty or at its default";
const PINS =
  "adds a foreign key that keeps a release before from changing what it points to: point it at an id, or say ON UPDATE cascade";
const EMPTIES =
  "lets a foreign key empty a column that must be filled (ON DELETE set null), which stops the delete of a release before";
const HOLDS =
  "adds a foreign key that keeps a release before from deleting what it points to: say ON DELETE cascade or set null";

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
    'CREATE INDEX "vessels_flag_idx" ON "vessels" USING btree ("flag");--> statement-breakpoint',
    'CREATE UNIQUE INDEX "vessels_berth_key" ON "vessels" USING btree ("berth_number","berth_id") WHERE "vessels"."berth_id" is not null;--> statement-breakpoint',
    'CREATE UNIQUE INDEX "berths_vessel_key" ON "berths" USING btree ("vessel_id");--> statement-breakpoint',
    'ALTER TYPE "public"."mooring" ADD VALUE \'anchor\';--> statement-breakpoint',
    'INSERT INTO "berths" ("id", "vessel_id") SELECT gen_random_uuid(), "id" FROM "vessels";--> statement-breakpoint',
    'GRANT SELECT ON "berths" TO "harbour_reader";--> statement-breakpoint',
    "COMMENT ON TABLE \"berths\" IS 'where a vessel lies';",
  ].join("\n");
  assert.deepEqual(findingsOf(sql), []);
  assert.equal(readingOf(sql).statements, 17);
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
      'ALTER TABLE "vessels" ADD COLUMN "owner_id" uuid NOT NULL;',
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
      'INSERT INTO "vessels" ("id") VALUES (1);',
      'INSERT INTO "vessels" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;',
      'WITH lying AS (SELECT * FROM "berths") INSERT INTO "vessels" SELECT * FROM lying;',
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
      "CREATE EXTENSION pg_trgm;",
      'CREATE SCHEMA "away" CREATE TABLE "berths" ("id" uuid);',
      'CREATE TABLE "berths" AS SELECT * FROM "vessels";',
      'CREATE TABLE "berths" ("id" uuid) WITH (fillfactor = 70);',
      'CREATE TABLE "berths" (LIKE "vessels" INCLUDING ALL);',
      'CREATE TABLE "berths" ("id" uuid, EXCLUDE USING gist ("id" WITH =));',
      'ALTER TABLE "vessels" ADD COLUMN "draught" integer STORAGE plain;',
      'ALTER TABLE "vessels" ADD COLUMN "draught" harbour.depth;',
      'ALTER TABLE "vessels" ADD COLUMN "draught" integer DEFAULT sounded();',
      'ALTER TABLE "vessels" ADD COLUMN "number" int GENERATED ALWAYS AS IDENTITY (MAXVALUE 9);',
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
    { line: 4, what: "adds rows to a table a release before reads" },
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
    ["INSERT INTO t VALUES (E'')", "ALTER TABLE t DROP COLUMN c", "INSERT INTO t VALUES ('t_x')"],
  );
  // Without the E a backslash is a letter like any other.
  assert.deepEqual(
    statementsOf("INSERT INTO t VALUES ('a\\'); DROP TABLE t;").map(({ text }) => text),
    ["INSERT INTO t VALUES ('t_a_x5c_')", "DROP TABLE t"],
  );
  // A name that ends in e is no E before a text.
  assert.deepEqual(
    statementsOf("SELECT name'\\'; DROP TABLE t;").map(({ text }) => text),
    ["SELECT name't__x5c_'", "DROP TABLE t"],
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
      'ALTER TABLE "vessels" ADD CONSTRAINT "c" FOREIGN KEY ("draught") REFERENCES "depths"("id") ON DELETE set null;',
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
  // What the check does not know: a function, and one that goes by the name of a column.
  for (const condition of [
    'seaworthy("flag")',
    'draught("flag") > 0',
    '"harbour"."seaworthy"("flag")',
  ]) {
    assert.deepEqual(
      after(`ALTER TABLE "vessels" ADD CONSTRAINT "c" CHECK (${condition});`),
      [UNSURE],
      condition,
    );
  }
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
  const unsure = [
    "adds a unique index over new columns, and cannot tell that the rows of a release before differ there, which leaves each of them empty or at its default",
  ];
  const constraint = ["adds a constraint over what a release before writes"];
  assert.deepEqual(
    after(
      'CREATE UNIQUE INDEX "k" ON "vessels" USING btree ("flag","call_sign" text_pattern_ops);',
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
    after('ALTER TABLE "vessels" ADD CONSTRAINT "k" UNIQUE ("flag", "call_sign");'),
    [],
  );
  // Every row the release before writes holds the same flag, and nothing it writes is kept out by a column of its own.
  assert.deepEqual(after('CREATE UNIQUE INDEX "k" ON "vessels" ("flag");'), index);
  assert.deepEqual(after('CREATE UNIQUE INDEX "k" ON "vessels" ("harbour_id","berth_id");'), index);
  // What is worked out of nothing is nothing, unless something else is given for it.
  assert.deepEqual(after('CREATE UNIQUE INDEX "k" ON "vessels" (lower("call_sign"));'), []);
  assert.deepEqual(
    after('CREATE UNIQUE INDEX "k" ON "vessels" (coalesce("call_sign", \'\'));'),
    index,
  );
  // A row that does not meet the condition of the index is not in it.
  assert.deepEqual(
    after('CREATE UNIQUE INDEX "k" ON "vessels" ("flag") WHERE "call_sign" is not null;'),
    [],
  );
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
    unsure,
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
      harmless: 0,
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
    { idx: 1, tag: "0001_b", when: 20 },
    { idx: 0, tag: "0000_a", when: 10 },
    { idx: 2, tag: "0000_late", when: 30 },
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

test("lets no migration behind one that was made later, which a database that has it would pass over", () => {
  const journal = (...whens) => whens.map((when, idx) => ({ idx, tag: `000${idx}_m`, when }));
  const files = ["0000_m.sql", "0001_m.sql", "0002_m.sql"];
  assert.deepEqual(orderOf(journal(10, 20, 30), files), { files });
  for (const whens of [
    [10, 30, 20],
    [10, 20, 20],
    [10, 20, undefined],
  ]) {
    assert.match(
      orderOf(journal(...whens), files).error,
      /runs 0002_m\.sql after 0001_m\.sql, and its journal says it was made no later/,
    );
  }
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

test("refuses a check over new columns that a row of the release before fails, in any spelling, and passes one it does not", () => {
  // The review's case: the column is empty in every row the release before writes.
  const after = (columns, condition, behind = "") =>
    whats(
      `ALTER TABLE "tasks" ${columns
        .map((column) => `ADD COLUMN ${column}`)
        .join(", ")};\nALTER TABLE "tasks" ADD CONSTRAINT "c" CHECK (${condition})${behind};`,
    );
  const day = ['"made_on" date', '"made_by" uuid'];
  const number = (rest) => [`"weight" integer${rest}`];
  const word = (rest) => [`"kind" text${rest}`];
  const tags = (given) => [`"tags" text[] DEFAULT ${given} NOT NULL`];
  const cases = [
    // It must be filled, however that is said.
    [day, '"made_on" is not null', [FAILS]],
    [day, '"tasks"."made_on" IS NOT NULL', [FAILS]],
    [day, 'not ("made_on" is null)', [FAILS]],
    [day, "made_on NOTNULL", [FAILS]],
    [day, '"made_on" is distinct from null', [FAILS]],
    [day, 'num_nulls("made_on") = 0', [FAILS]],
    [day, "coalesce(\"made_on\"::text, '') <> ''", [FAILS]],
    [day, "length(coalesce(made_on::text, '')) > 0", [FAILS]],
    [day, "case when made_on is null then false else true end", [FAILS]],
    // Exactly one of two, and at least one.
    [day, '("made_on" is null) <> ("made_by" is null)', [FAILS]],
    [day, 'num_nonnulls("made_on", "made_by") = 1', [FAILS]],
    [day, '("made_on" is not null)::int + ("made_by" is not null)::int = 1', [FAILS]],
    [day, '"made_on" is not null or "made_by" is not null', [FAILS]],
    // Both or neither, at most one, and whatever says nothing of an empty one.
    [day, '("made_on" is null) = ("made_by" is null)', []],
    [day, 'num_nonnulls("made_on", "made_by") <= 1', []],
    [day, '"made_on" is null or "made_by" is not null', []],
    [day, "\"made_on\" > '2026-01-01'", []],
    [number(""), '"weight" between 1 and 9', []],
    [number(""), '"weight" not between 1 and 9', []],
    [number(""), '"weight" in (1, 2, 3) and "weight" % 2 = 0', []],
    // A half is cut off, and the two bounds may stand in either order: neither is worked out.
    [number(" DEFAULT 5"), '"weight" / 2 = 2.5', [UNSURE]],
    [number(" DEFAULT 5"), '"weight" not between symmetric 9 and 1', [UNSURE]],
    [word(""), "\"kind\" = any (array['a', 'b']::text[])", []],
    [word(""), '"kind" like \'a%\' or length("kind") > 3', []],
    [word(" DEFAULT 'none' NOT NULL"), "\"kind\" like 'task-%'", [UNSURE]],
    [word(" DEFAULT 'none' NOT NULL"), "\"kind\" ilike 'task-%'", [UNSURE]],
    [word(" DEFAULT 'none' NOT NULL"), "\"kind\" similar to 'task-%'", [UNSURE]],
    // A letter may take more than one byte.
    [word(" DEFAULT 'éé' NOT NULL"), 'octet_length("kind") <= 3', [FAILS]],
    [word(" DEFAULT 'éé' NOT NULL"), 'length("kind") <= 3', []],
    // A default is held to the check as nothing is.
    [number(" DEFAULT 5"), '"weight" between 1 and 9', []],
    [number(" DEFAULT 0 NOT NULL"), '"weight" between 1 and 9', [FAILS]],
    [number(" DEFAULT -1"), '"weight" >= 0', [FAILS]],
    [number(" DEFAULT 2 + 2 * 3"), '"weight" = 8', []],
    [number(" DEFAULT 0 NOT NULL"), '"weight" is not null', []],
    [word(" DEFAULT 'a' NOT NULL"), "\"kind\" in ('a', 'b')", []],
    [word(" DEFAULT 'c'"), "\"kind\" in ('a', 'b')", [FAILS]],
    [word(" DEFAULT 'a'::text"), "\"kind\" = any (array['a', 'b'])", []],
    [word(" DEFAULT 'c'::text"), "\"kind\" = any (array['a', 'b']::text[])", [FAILS]],
    [word(" DEFAULT 'c'::text"), "\"kind\" <> all (array['a', 'b'])", []],
    [word(" DEFAULT 'a'::text"), "\"kind\" <> all (array['a', 'b'])", [FAILS]],
    [word(" DEFAULT 'a'::text"), "\"kind\" = any (array['a', 'b'] || array['c'])", [UNSURE]],
    // What PostgreSQL has of its own answers nothing for nothing, and is not followed beyond that.
    [word(""), "btrim(\"kind\") <> ''", []],
    [word(""), 'btrim("kind") is not null', [FAILS]],
    [word(" DEFAULT 'a'"), "btrim(\"kind\") <> ''", [UNSURE]],
    [['"tags" text[]'], 'cardinality("tags") > 0', []],
    // How many values a list holds is known of one that is written plainly, and of no other.
    [tags("'{}'"), 'cardinality("tags") <= 20', []],
    [tags("'{}'"), 'cardinality("tags") > 0', [FAILS]],
    [tags("'{a,b}'"), 'cardinality("tags") = 2', []],
    [tags("'{\"a,b\"}'"), 'cardinality("tags") = 1', [UNSURE]],
    // Nothing is in an empty list, and that is an answer: no even for nothing.
    [[...tags("'{}'"), '"chosen" text'], '"chosen" = any ("tags")', [FAILS]],
    [[...tags("'{}'"), '"chosen" text'], 'not ("chosen" <> all ("tags"))', [FAILS]],
    [[...tags("'{}'"), '"chosen" text'], '"chosen" <> all ("tags")', []],
    [[...tags("array[]::text[]"), '"chosen" text'], '"chosen" = any ("tags")', [UNSURE]],
    [[...tags("'{a}'"), '"chosen" text'], '"chosen" = any ("tags")', []],
    [['"tags" text[]', '"chosen" text'], '"chosen" = any ("tags")', []],
    // Two lists are put together though one is not there.
    [['"tags" text[]'], "'a' = any (\"tags\" || array['b'])", [UNSURE]],
    // JSON is known by its kind, and by no more: another spelling may say the same.
    [["\"more\" jsonb DEFAULT '[]'::jsonb NOT NULL"], "jsonb_typeof(\"more\") = 'array'", []],
    [["\"more\" jsonb DEFAULT '{}' NOT NULL"], "jsonb_typeof(\"more\") = 'array'", [FAILS]],
    [
      ["\"more\" jsonb DEFAULT '{}' NOT NULL"],
      'jsonb_typeof("more") = \'object\' and octet_length("more"::text) <= 16384',
      [],
    ],
    [["\"more\" jsonb DEFAULT '[]' NOT NULL"], 'octet_length("more"::text) > 2', [FAILS]],
    [['"more" jsonb DEFAULT \'{"a":1}\''], 'octet_length("more"::text) < 8', [UNSURE]],
    [
      ["\"more\" jsonb DEFAULT 'null'::jsonb"],
      '"more" is null or jsonb_typeof("more") = \'null\'',
      [],
    ],
    [["\"more\" jsonb DEFAULT '[1, 2]'"], "\"more\" <> '[1,2]'", [UNSURE]],
    [["\"weight\" integer DEFAULT '5'"], '"weight" < 10', []],
    [word(" DEFAULT 'it''s'"), 'char_length("kind") = 4', []],
    [word(" DEFAULT '09:00' NOT NULL"), "\"kind\" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'", []],
    [word(" DEFAULT '9' NOT NULL"), "\"kind\" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'", [FAILS]],
    [word(" DEFAULT '9' NOT NULL"), "\"kind\" ~ '^\\d$'", [UNSURE]],
    [['"on" boolean DEFAULT false NOT NULL'], '"on"', [FAILS]],
    [['"on" boolean DEFAULT false NOT NULL'], 'not "on" or false', []],
    [['"at" timestamp with time zone DEFAULT now() NOT NULL'], '"at" is not null', []],
    [['"at" timestamp with time zone DEFAULT now()'], "\"at\" > '2026-01-01'", [UNSURE]],
  ];
  for (const [columns, condition, found] of cases) {
    assert.deepEqual(after(columns, condition), found, `${columns}: ${condition}`);
    assert.deepEqual(after(columns, condition, " NOT VALID"), found, `${condition} NOT VALID`);
  }
  // Written with its column.
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD COLUMN made_on date CHECK (made_on IS NOT NULL);"),
    [FAILS],
  );
  assert.deepEqual(whats("ALTER TABLE tasks ADD COLUMN weight int CHECK (weight > 0);"), []);
  // A check that is known to fail comes only with the first release of a line, as a column that
  // must be filled does; one the check cannot tell of passes under either mark.
  const marked = (mark, column) =>
    findingsOf(
      `ALTER TABLE tasks ADD COLUMN ${column};\n-- ${mark}\nALTER TABLE tasks ADD CHECK (weight IS NOT NULL);`,
      { release: "0.9.2", before: "0.9.1" },
    ).length;
  const reason = "backfill: every release before gives the column a value by its own trigger";
  assert.equal(marked(reason, "weight int"), 1);
  assert.equal(
    marked(reason, "weight timestamptz; ALTER TABLE tasks ALTER weight SET DEFAULT now()"),
    0,
  );
});

test("passes what asks the rows that are there, and what the migration alone waits for", () => {
  assert.deepEqual(whats('ALTER TABLE "tasks" VALIDATE CONSTRAINT "c";'), []);
  assert.deepEqual(whats("SET LOCAL lock_timeout = '5s';\nSET statement_timeout TO 0;"), []);
  // What else is set may change how the statements behind it are read.
  for (const set of [
    "SET LOCAL search_path = other",
    "SET ROLE other",
    "SET LOCAL lock_timeout = '5s', x",
  ]) {
    assert.equal(whats(`${set};`).length, 1, set);
  }
  // A default that its type refuses fails the write of the release before.
  assert.equal(whats("ALTER TABLE tasks ADD COLUMN more jsonb DEFAULT '[';").length, 1);
});

test("refuses a foreign key that keeps the release before from deleting, onto a table it has or one that goes with it", () => {
  // The review's case: a team a later release's row names can no longer be deleted.
  const pins = (rule) =>
    [
      'CREATE TABLE "team_pins" ("id" uuid PRIMARY KEY NOT NULL, "team_id" uuid NOT NULL);',
      `ALTER TABLE "team_pins" ADD CONSTRAINT "k" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id")${rule};`,
    ].join("\n");
  for (const rule of [
    "",
    " ON DELETE no action ON UPDATE no action",
    " ON DELETE RESTRICT",
    " ON UPDATE cascade",
  ]) {
    assert.deepEqual(whats(pins(rule)), [HOLDS], rule);
  }
  assert.deepEqual(whats(pins(" ON DELETE cascade ON UPDATE no action")), []);
  // What lets go must be able to: a column that must be filled stops the delete all the same.
  assert.deepEqual(whats(pins(" ON DELETE set null")), [EMPTIES]);
  assert.deepEqual(
    whats(pins(" ON DELETE set null").replace('"team_id" uuid NOT NULL', '"team_id" uuid')),
    [],
  );
  // Written in the table, by the column or on its own, and with a column added to an older one.
  assert.deepEqual(whats("CREATE TABLE pins (team_id uuid REFERENCES teams(id));"), [HOLDS]);
  assert.deepEqual(
    whats("CREATE TABLE pins (team_id uuid REFERENCES teams(id) ON DELETE CASCADE);"),
    [],
  );
  assert.deepEqual(
    whats(
      "CREATE TABLE pins (a uuid, b uuid, CONSTRAINT k FOREIGN KEY (a, b) REFERENCES teams(a, b));",
    ),
    [PINS, HOLDS],
  );
  assert.deepEqual(
    whats(
      "CREATE TABLE pins (a uuid NOT NULL, b uuid, FOREIGN KEY (a, b) REFERENCES teams(a, b) ON DELETE SET NULL (b) ON UPDATE CASCADE);",
    ),
    [],
  );
  // Where the columns are not said they are what names its rows, which may be no id.
  assert.deepEqual(whats("CREATE TABLE pins (team uuid REFERENCES teams ON DELETE CASCADE);"), [
    PINS,
  ]);
  // A name the release before may change is kept from it as a row it may delete is.
  const named = (rule) =>
    `CREATE TABLE pins (handle text REFERENCES people(handle) ON DELETE CASCADE${rule});`;
  assert.deepEqual(whats(named("")), [PINS]);
  assert.deepEqual(whats(named(" ON UPDATE NO ACTION")), [PINS]);
  assert.deepEqual(whats(named(" ON UPDATE CASCADE")), []);
  assert.deepEqual(whats("ALTER TABLE tasks ADD COLUMN pin uuid REFERENCES teams(id);"), [HOLDS]);
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD COLUMN pin uuid REFERENCES teams(id) ON DELETE SET NULL;"),
    [],
  );
  assert.deepEqual(
    whats(
      "ALTER TABLE tasks ADD COLUMN pin uuid; ALTER TABLE tasks ADD FOREIGN KEY (pin) REFERENCES teams(id);",
    ),
    [HOLDS],
  );
  // Every row the release before writes would point to the parent the default names.
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD COLUMN pin int DEFAULT 1 REFERENCES teams(id) ON DELETE CASCADE;"),
    ["adds a column that points to another table and gives every row the same"],
  );
  // Between tables of the release's own it binds nobody, unless the rows it holds go with older ones.
  const own =
    "CREATE TABLE pins (id uuid PRIMARY KEY, team_id uuid); CREATE TABLE notes (pin_id uuid);";
  const held = "ALTER TABLE notes ADD FOREIGN KEY (pin_id) REFERENCES pins(id);";
  const goes = "ALTER TABLE pins ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;";
  assert.deepEqual(whats(`${own} ${held}`), []);
  assert.deepEqual(whats(`${own} ${held} ${goes}`), [HOLDS]);
  assert.deepEqual(whats(`${own} ${goes} ${held}`), [HOLDS]);
  // A mark with a reason lets one pass, in any release.
  assert.deepEqual(
    findingsOf(
      pins(";")
        .replace(";;", ";")
        .replace(
          "ALTER",
          "-- backfill: no release before 0.9.4 deletes a team that a pin can name\nALTER",
        ),
      { release: "0.9.4", before: "0.9.3" },
    ),
    [],
  );
});

test("refuses what changes how the release before writes or reads a column it has", () => {
  assert.deepEqual(whats("ALTER TABLE tasks ALTER COLUMN state SET DEFAULT 'later';"), [
    "changes what a column holds where a release before leaves it out",
  ]);
  assert.deepEqual(whats("ALTER TABLE tasks ALTER COLUMN title DROP NOT NULL;"), [
    "lets a column be empty that every release before reads as filled",
  ]);
  const own = "ALTER TABLE tasks ADD COLUMN pin int NOT NULL DEFAULT 1;";
  assert.deepEqual(whats(`${own} ALTER TABLE tasks ALTER pin DROP NOT NULL;`), []);
  assert.deepEqual(whats(`${own} ALTER TABLE tasks ALTER pin SET DEFAULT 2;`), []);
  // Filled by its default whichever statement says that it must be; and where that is not known, a
  // mark says so inside a line too, as it does not of a column with no default.
  const filled = (given, mark = "") =>
    whats(
      `ALTER TABLE tasks ADD pin int${given};\n${mark}ALTER TABLE tasks ALTER pin SET NOT NULL;`,
      {
        release: "0.9.2",
        before: "0.9.1",
      },
    );
  assert.deepEqual(filled(" DEFAULT 0"), []);
  assert.deepEqual(filled(""), ["makes a column one that must be filled"]);
  const since = "; ALTER TABLE tasks ALTER pin SET DEFAULT 0";
  assert.deepEqual(filled(since), [
    "makes a column one that must be filled, and cannot tell that its default does",
  ]);
  const why = "-- harmless: no row is written between the two statements, and the table is empty\n";
  assert.deepEqual(filled(since, why), []);
  assert.equal(filled("", why).length, 1);
  // Nobody tries a default before a row is written with it.
  const given = (type, value) =>
    whats(
      `ALTER TABLE tasks ADD given ${type}; ALTER TABLE tasks ALTER given SET DEFAULT ${value};`,
    );
  for (const [type, value] of [
    ["text", "'some'"],
    ["boolean", "false"],
    ["integer", "7"],
    ["timestamptz", "now()"],
    ["uuid", "gen_random_uuid()"],
    ["uuid", "NULL"],
  ]) {
    assert.deepEqual(given(type, value), [], value);
  }
  for (const [type, value, said = value] of [
    ["varchar(2)", "'some'"],
    ["integer", "'1'"],
    ["smallint", "70000"],
    ["integer", "4 / 0"],
    ["integer", "heavy()", "HEAVY()"],
  ]) {
    assert.deepEqual(given(type, value), [
      `gives a column a default, which is tried first as a release before writes, and cannot tell that it is one of its type (${said.toUpperCase()})`,
    ]);
  }
  // A default given behind a unique index gives every row of the release before the same.
  const bound = [
    "gives a column a default behind a constraint or a unique index it was laid under",
  ];
  const later = "ALTER TABLE tasks ALTER pin SET DEFAULT 2;";
  assert.deepEqual(
    whats(`ALTER TABLE tasks ADD pin int; CREATE UNIQUE INDEX i ON tasks (pin); ${later}`),
    bound,
  );
  assert.deepEqual(whats(`ALTER TABLE tasks ADD pin int UNIQUE; ${later}`), bound);
  assert.deepEqual(
    whats(`ALTER TABLE tasks ADD pin int; ALTER TABLE tasks ADD CHECK (pin < 2); ${later}`),
    bound,
  );
  // What is worked out of a value may fail for one the release before writes.
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD COLUMN n int GENERATED ALWAYS AS (body::int) STORED;"),
    [
      "adds a column worked out of what a release before writes, which fails its write where that fails",
    ],
  );
  const works = [
    "adds an index that works something out of what a release before writes, which fails its write where that fails",
  ];
  for (const key of ["(body::int)", "(cast(body as int))", "(1 / weight)", "(parsed(body))"]) {
    assert.deepEqual(whats(`CREATE INDEX i ON tasks (${key});`), works, key);
  }
  // So may a type made of a text that is there, a document say, which is no other spelling of it.
  for (const key of [
    "(body::jsonb)",
    "(weight * 2)",
    "id) WHERE (body::int > 2",
    "id) WHERE (due(state)",
  ]) {
    assert.deepEqual(whats(`CREATE INDEX i ON tasks (${key});`), works, key);
  }
  for (const key of ["title", "length(body)", "(md5(body))", "weight, made_on DESC NULLS LAST"]) {
    assert.deepEqual(whats(`CREATE INDEX i ON tasks (${key});`), [], key);
  }
  assert.deepEqual(
    whats("CREATE INDEX i ON tasks (title) WHERE state in ('open') and body is not null;"),
    [],
  );
});

test("refuses a column that numbers the rows of the release before in a smallint, where its numbers end", () => {
  const ends = [
    "adds a column that numbers the rows in a smallint, whose numbers end at 32767: from then on a release before writes no row",
  ];
  for (const [type, found] of [
    ["smallserial NOT NULL", ends],
    ["smallint GENERATED ALWAYS AS IDENTITY NOT NULL", ends],
    ["int2 GENERATED BY DEFAULT AS IDENTITY", ends],
    ["serial NOT NULL", []],
    ["bigint GENERATED ALWAYS AS IDENTITY NOT NULL", []],
  ]) {
    assert.deepEqual(whats(`ALTER TABLE tasks ADD COLUMN "row" ${type};`), found, type);
  }
  // The release before writes no row of a table the release makes.
  assert.deepEqual(whats('CREATE TABLE pins ("row" smallserial PRIMARY KEY);'), []);
});

test("passes a list as a default, whose commas part no action from the next", () => {
  assert.deepEqual(
    whats(
      "ALTER TABLE tasks ADD COLUMN kinds text[] DEFAULT ARRAY['a','b']::text[] NOT NULL, ADD COLUMN pin int;",
    ),
    [],
  );
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD COLUMN kinds text[] DEFAULT ARRAY['a','b'], DROP COLUMN pin;"),
    ["drops a column"],
  );
});

test("refuses a constraint dropped where it may not be there, as any other", () => {
  for (const [statement, what] of [
    ["ALTER TABLE vessels DROP CONSTRAINT IF EXISTS vessels_old_check;", "drops a constraint"],
    ["ALTER TABLE vessels DROP COLUMN IF EXISTS flag;", "drops a column"],
    ["DROP INDEX IF EXISTS vessels_old_idx;", "drops what a release before may use (DROP INDEX)"],
  ]) {
    assert.deepEqual(whats(statement), [what], statement);
  }
});

const LONG =
  "adds an index, and cannot tell that it holds whatever a release before writes: a value longer than an index holds fails the write";

test("refuses an index over what a release before writes at any length, by the types of the columns that are there", () => {
  for (const key of [
    "body",
    "id, body DESC",
    "(lower(body))",
    "(data->>'key')",
    "id) INCLUDE (body",
    "elsewhere",
  ]) {
    assert.deepEqual(whats(`CREATE INDEX i ON tasks (${key});`), [LONG], key);
  }
  // A hash holds little of anything, and so do the words of a document; those of a list are held whole.
  assert.deepEqual(whats("CREATE INDEX i ON tasks USING hash (body);"), []);
  assert.deepEqual(whats("CREATE INDEX i ON tasks USING gin (data jsonb_path_ops);"), []);
  assert.deepEqual(whats("CREATE INDEX i ON tasks USING gin (pins);"), []);
  assert.deepEqual(whats("CREATE INDEX i ON tasks USING gin (kinds);"), [LONG]);
  assert.deepEqual(whats("CREATE INDEX i ON tasks USING gist (id);"), [LONG]);
  // Two that fit an index each by itself and not together, however the second is held in it.
  const wide = schemaOf([
    "CREATE TABLE tasks (id uuid, one varchar(500), other varchar(500), short varchar(99));",
  ]);
  const over = (definition, added = "") =>
    whats(`${added}CREATE INDEX i ON tasks (${definition});`, { schema: wide });
  for (const definition of ["one, other", "one) INCLUDE (other"]) {
    assert.deepEqual(over(definition), [LONG], definition);
  }
  for (const definition of ["one", "id, one, short", "other, md5(one)"]) {
    assert.deepEqual(over(definition), [], definition);
  }
  // A text of the later release beside one the release before may make longer, or may not.
  const note = "ALTER TABLE tasks ADD note text; ";
  assert.deepEqual(over("note, one", note), [LONG]);
  assert.deepEqual(over("note, id", note), []);
  assert.deepEqual(over("mark, one", "ALTER TABLE tasks ADD mark varchar(99); "), []);
  // What the release adds the release before does not write.
  assert.deepEqual(whats("ALTER TABLE tasks ADD note text; CREATE INDEX i ON tasks (note);"), []);
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD note text; CREATE INDEX i ON tasks (lower(note));"),
    [],
  );
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD note text; CREATE INDEX i ON tasks (lower(body || note));"),
    [LONG],
  );
  assert.deepEqual(whats("CREATE INDEX i ON tasks (id) WITH (fillfactor = 70);"), [
    "adds an index in words the check does not know (WITH (FILLFACTOR =)",
  ]);
});

test("keeps the types of the columns as the migrations leave them", () => {
  const over = (before, columns, now = "") =>
    whats(`${now}CREATE INDEX i ON a (${columns});`, { schema: schemaOf(before) });
  const table =
    'CREATE TABLE "a" ("one" int NOT NULL, "two" text, CONSTRAINT "c" CHECK ("one" > 0));';
  assert.deepEqual(over([table], "one"), []);
  assert.deepEqual(over([table], "two"), [LONG]);
  // Whatever its last migration made of it, and nothing of what a name no longer is of.
  assert.deepEqual(over([table, "ALTER TABLE a ALTER one TYPE text;"], "one"), [LONG]);
  assert.deepEqual(
    over([table, "ALTER TABLE a ALTER COLUMN two SET DATA TYPE uuid USING two::uuid;"], "two"),
    [],
  );
  assert.deepEqual(
    over([table, "ALTER TABLE a ADD COLUMN three uuid, DROP COLUMN one;"], "three"),
    [],
  );
  assert.deepEqual(over([table, "ALTER TABLE a DROP COLUMN one;"], "one"), [LONG]);
  assert.deepEqual(over([table, "ALTER TABLE a RENAME one TO two;"], "one"), [LONG]);
  assert.deepEqual(over([table, "ALTER TABLE a RENAME TO b;"], "one"), [LONG]);
  assert.deepEqual(over([table, "DROP TABLE IF EXISTS a CASCADE;"], "one"), [LONG]);
  assert.deepEqual(over([table, "CREATE TABLE IF NOT EXISTS a (two uuid);"], "one"), []);
  // A block may have changed the table it names, and one that builds its statements any.
  assert.deepEqual(
    over([table, "DO $$ BEGIN ALTER TABLE ONLY a ALTER one TYPE text; END $$;"], "one"),
    [LONG],
  );
  assert.deepEqual(over([table, 'DO $$ BEGIN ALTER TABLE public."a" ADD b int; END $$;'], "one"), [
    LONG,
  ]);
  assert.deepEqual(over([table, "DO $$ BEGIN ALTER TABLE b ADD b int; END $$;"], "one"), []);
  assert.deepEqual(over([table, "DO $$ BEGIN EXECUTE x; END $$;"], "one"), [LONG]);
  // And what the same migration did to it a statement before.
  const retyped =
    "-- contract: since 0.9.0, every release reads the column as the text it now is\nALTER TABLE a ALTER one TYPE text;\n";
  assert.deepEqual(over([table], "one", retyped), [LONG]);
});

test("refuses a key that empties a column which must be filled or is under a condition, in whatever order they come", () => {
  const RULE =
    "lets a foreign key empty or change a column under a condition that may then fail, which stops the delete or the change of a release before";
  const UNIQUE =
    "lets a foreign key empty or change a column of a unique index in which the row may then meet another, which stops the delete or the change of a release before";
  const REFUSES =
    "lets a foreign key empty or change a column of a type that may refuse it, which may stop the delete or the change of a release before";
  const POINTED =
    "lets a foreign key empty or change a column that another key points to, which stops the delete or the change of a release before";
  const pins = (more, team = "") =>
    whats(
      `CREATE TABLE pins (id uuid PRIMARY KEY, task_id uuid REFERENCES tasks(id) ON DELETE CASCADE, team_id uuid REFERENCES teams(id) ON DELETE SET NULL${team}${more};`,
    );
  // The review's case: exactly one of two, and the team goes.
  assert.deepEqual(pins(", CHECK (num_nonnulls(task_id, team_id) = 1))"), [RULE]);
  assert.deepEqual(
    pins("); ALTER TABLE pins ADD CHECK (team_id IS NOT NULL OR task_id IS NOT NULL)"),
    [RULE],
  );
  assert.deepEqual(pins(")", " CHECK (team_id IS NOT NULL)"), [RULE]);
  // A condition that an empty one meets, and one of other columns.
  assert.deepEqual(
    pins(", at_day int, CHECK (at_day > 0), CHECK (team_id IS NULL OR task_id IS NOT NULL))"),
    [],
  );
  assert.deepEqual(pins(", CHECK (team_id <> id))"), []);
  // Filled at once, later in the release, or as a part of what names the row.
  assert.deepEqual(pins(")", " NOT NULL"), [EMPTIES]);
  assert.deepEqual(pins("); ALTER TABLE pins ALTER COLUMN team_id SET NOT NULL"), [EMPTIES]);
  assert.deepEqual(
    whats(
      "CREATE TABLE pins (a uuid, team_id uuid REFERENCES teams(id) ON DELETE SET NULL, PRIMARY KEY (a, team_id));",
    ),
    [EMPTIES],
  );
  assert.deepEqual(
    pins(
      "); ALTER TABLE pins ALTER team_id SET NOT NULL; ALTER TABLE pins ALTER team_id DROP NOT NULL",
    ),
    [EMPTIES],
  );
  // A type of somebody's own may refuse to be empty; one of the release's own words does not.
  assert.deepEqual(
    whats("CREATE TABLE pins (team filled REFERENCES teams(id) ON DELETE SET NULL);"),
    [REFUSES],
  );
  assert.deepEqual(
    whats(
      "CREATE TYPE kind AS ENUM ('a'); CREATE TABLE pins (kind kind REFERENCES kinds(id) ON DELETE SET NULL); ALTER TABLE tasks ADD kind kind;",
    ),
    [],
  );
  // A default is as good as nothing where it is nothing, and else names a row that may not be there.
  const byDefault = (given) =>
    whats(`CREATE TABLE pins (team_id uuid${given} REFERENCES teams(id) ON DELETE SET DEFAULT);`);
  assert.deepEqual(byDefault(""), []);
  assert.deepEqual(byDefault(" NOT NULL"), [EMPTIES]);
  assert.deepEqual(byDefault(" CHECK (team_id IS NOT NULL)"), [RULE]);
  assert.deepEqual(byDefault(" DEFAULT gen_random_uuid()"), [
    "adds a foreign key that gives a column its default as the row it points to goes or changes, and cannot tell that the row the default names is there",
  ]);
  // A unique index in which two rows are alike once both are empty.
  assert.deepEqual(pins("); CREATE UNIQUE INDEX i ON pins (team_id)"), []);
  assert.deepEqual(
    pins("); CREATE UNIQUE INDEX i ON pins (task_id, team_id) WHERE team_id IS NOT NULL"),
    [],
  );
  assert.deepEqual(
    pins("); CREATE UNIQUE INDEX i ON pins (task_id) WHERE team_id IS NOT NULL"),
    [],
  );
  assert.deepEqual(pins("); CREATE UNIQUE INDEX i ON pins (task_id) WHERE team_id IS NULL"), [
    UNIQUE,
  ]);
  assert.deepEqual(pins("); CREATE UNIQUE INDEX i ON pins (task_id, team_id) NULLS NOT DISTINCT"), [
    UNIQUE,
  ]);
  assert.deepEqual(pins(", UNIQUE NULLS NOT DISTINCT (task_id, team_id))"), [UNIQUE]);
  assert.deepEqual(
    pins("); CREATE UNIQUE INDEX i ON pins (task_id, coalesce(team_id::text, ''))"),
    [UNIQUE],
  );
  // And what another table of the release points to.
  assert.deepEqual(
    pins(
      ", UNIQUE (id, team_id)); CREATE TABLE notes (a uuid, b uuid, FOREIGN KEY (a, b) REFERENCES pins (id, team_id) ON DELETE CASCADE)",
    ),
    [POINTED],
  );
  // The same of a table every release has, whose new columns the later release fills.
  const lent =
    "ALTER TABLE tasks ADD lent_to uuid; ALTER TABLE tasks ADD lent_at timestamptz; ALTER TABLE tasks ADD FOREIGN KEY (lent_to) REFERENCES people(id) ON DELETE SET NULL;";
  const together = "ALTER TABLE tasks ADD CHECK ((lent_to IS NULL) = (lent_at IS NULL));";
  assert.deepEqual(whats(lent), []);
  assert.deepEqual(whats(`${lent} ${together}`), [RULE]);
  const [one, two, key] = lent.split(/(?<=;) /);
  assert.deepEqual(whats([one, two, together, key].join(" ")), [RULE]);
  // Given another value and not emptied, a column is held to its conditions and to no more.
  const named = (more) =>
    whats(
      `CREATE TABLE pins (task_id uuid, handle text NOT NULL REFERENCES people(handle) ON DELETE CASCADE ON UPDATE CASCADE, UNIQUE (task_id, handle)${more});`,
    );
  assert.deepEqual(named(""), []);
  assert.deepEqual(named(", CHECK (handle IS NOT NULL)"), []);
  assert.deepEqual(named(", CHECK (length(handle) < 20)"), [RULE]);
  // The name of the table alone is the whole row, whatever is in it.
  assert.deepEqual(pins(", CHECK (pins IS NOT NULL))"), [RULE]);
  assert.deepEqual(pins("); CREATE UNIQUE INDEX i ON pins ((pins IS NULL))"), [UNIQUE]);
  assert.deepEqual(
    whats(
      "CREATE TABLE pins (handle varchar(9) REFERENCES people(handle) ON DELETE CASCADE ON UPDATE CASCADE);",
    ),
    [REFUSES],
  );
});

test("refuses a key that takes rows of a table the release before has along with another's", () => {
  const along =
    "adds a foreign key that deletes rows of a table a release before has as another's row goes (ON DELETE cascade), which that release does not know of: say ON DELETE set null";
  assert.deepEqual(
    whats("ALTER TABLE tasks ADD COLUMN team_id uuid REFERENCES teams(id) ON DELETE CASCADE;"),
    [along],
  );
  assert.deepEqual(
    whats(
      "ALTER TABLE tasks ADD team_id uuid; ALTER TABLE tasks ADD FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;",
    ),
    [along],
  );
  assert.deepEqual(
    whats("CREATE TABLE pins (id uuid REFERENCES teams(id) ON DELETE SET NULL DEFERRABLE);"),
    ["adds a foreign key in words the check does not know (DEFERRABLE)"],
  );
});

test("refuses a unique index or constraint that holds a column the release before writes, though a new one stands beside it", () => {
  // The review's cases: that release moves a task, or changes its state, and meets a row the later one filled.
  const beside =
    "adds a unique index or constraint over a column a release before writes beside a new one: that release changes its own column in a row the later one filled, and may meet another row";
  const rank = "ALTER TABLE tasks ADD COLUMN rank int;";
  for (const index of [
    "CREATE UNIQUE INDEX i ON tasks (project_id, rank);",
    "CREATE UNIQUE INDEX i ON tasks (rank) WHERE state = 'doing';",
    "CREATE UNIQUE INDEX i ON tasks (rank, length(title));",
    "CREATE UNIQUE INDEX i ON tasks (project_id) WHERE rank IS NOT NULL;",
    "ALTER TABLE tasks ADD CONSTRAINT c UNIQUE (project_id, rank);",
  ]) {
    assert.deepEqual(whats(`${rank} ${index}`), [beside], index);
    // It is answered for by why no row meets another, with any release.
    assert.deepEqual(
      whats(
        `${rank}\n-- harmless: no release moves a task to another project, nor gives it a state anew\n${index}`,
        {
          release: "0.9.2",
          before: "0.9.1",
        },
      ),
      [],
      index,
    );
  }
  assert.deepEqual(whats(`${rank} CREATE UNIQUE INDEX i ON tasks (rank) WHERE rank > 0;`), []);
  assert.deepEqual(
    whats(`${rank} CREATE UNIQUE INDEX i ON tasks (rank) WHERE public.tasks.rank IS NOT NULL;`),
    [],
  );
});

test("refuses a column that may refuse to be left empty, in whatever words", () => {
  assert.deepEqual(whats("ALTER TABLE tasks ADD COLUMN w text DEFAULT (null) NOT NULL;"), [
    "adds a column that must be filled and has no default",
  ]);
  assert.deepEqual(
    whats("CREATE DOMAIN filled AS text NOT NULL; ALTER TABLE tasks ADD COLUMN kind filled;"),
    ["adds a column of a type the check does not know, which may refuse to be left empty (filled)"],
  );
  assert.deepEqual(whats('ALTER TABLE tasks ADD COLUMN kind "char", ADD COLUMN state "State";'), [
    'adds a column of a type the check does not know, which may refuse to be left empty ("char")',
    'adds a column of a type the check does not know, which may refuse to be left empty ("State")',
  ]);
  assert.deepEqual(whats("ALTER TABLE tasks ADD COLUMN kind text DEFAULT kind_of() NOT NULL;"), [
    "adds a column in words the check does not know (DEFAULT KIND_OF() NOT NULL)",
  ]);
  assert.deepEqual(whats("ALTER TABLE tasks ADD COLUMN at timestamptz DEFAULT now() UNIQUE;"), [
    "adds a column that must differ from row to row, and cannot tell that its default does",
  ]);
  for (const column of [
    "at timestamp (3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL",
    "sum numeric(12, 2) DEFAULT 0.5",
    'said character varying(20) COLLATE "C" DEFAULT NULL NULL',
    "one uuid CONSTRAINT k UNIQUE NULLS DISTINCT",
    '"bytes" "bytea"',
    'number bigint GENERATED ALWAYS AS IDENTITY (sequence name "s_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1) NOT NULL',
    "many double precision[] DEFAULT '{}'::double precision[] NOT NULL",
  ]) {
    assert.deepEqual(whats(`ALTER TABLE tasks ADD COLUMN ${column};`), [], column);
  }
});

test("refuses rows added where the release before reads them, and a query that calls what the check does not know", () => {
  const own = "CREATE TABLE pins (id uuid, n int, body jsonb);";
  const calls = (name) => [`calls what the check does not read (${name})`];
  assert.deepEqual(
    whats(
      `${own} WITH lying (a) AS (SELECT id FROM tasks) INSERT INTO pins (id, n) SELECT gen_random_uuid(), count(*) FROM lying;`,
    ),
    calls("lying"),
  );
  assert.deepEqual(
    whats(
      `${own} INSERT INTO pins (id, n, body) SELECT t.id, coalesce((SELECT max(e.n) FROM events e WHERE e.id IN (t.id)), 0), jsonb_build_object('a', c.a) FROM tasks t CROSS JOIN (VALUES ('x')) AS c (a);`,
    ),
    [],
  );
  assert.deepEqual(
    whats(`${own} INSERT INTO pins (id) SELECT scuttle(id) FROM tasks;`),
    calls("scuttle"),
  );
  assert.deepEqual(
    whats('CREATE MATERIALIZED VIEW v AS SELECT "scuttle"(id) FROM tasks;'),
    calls('"scuttle"'),
  );
  assert.deepEqual(whats("CREATE MATERIALIZED VIEW v AS SELECT count(*) FROM tasks;"), []);
  assert.deepEqual(whats("INSERT INTO tasks (id) VALUES (gen_random_uuid());"), [
    "adds rows to a table a release before reads",
  ]);
  assert.deepEqual(
    whats(
      "-- backfill: every project gets the task its first release made by hand, as any other\nINSERT INTO tasks (id) VALUES (gen_random_uuid());",
    ),
    [],
  );
});

test("lets what it cannot prove be answered for as harmless, with a reason, and nothing it knows to harm", () => {
  const harmless = "-- harmless: no title is longer than the 200 letters every release takes";
  const context = { release: "0.9.2", before: "0.9.1" };
  assert.deepEqual(whats(`${harmless}\nCREATE INDEX i ON tasks (body);`, context), []);
  assert.deepEqual(whats(`${harmless}\nVACUUM tasks;`, context), []);
  assert.deepEqual(whats("-- harmless: it is fine\nCREATE INDEX i ON tasks (body);", context), [
    `says "harmless:" and no reason beside it (${LONG})`,
  ]);
  assert.deepEqual(whats(`${harmless}\nALTER TABLE tasks DROP COLUMN body;`, context), [
    "drops a column",
  ]);
  assert.deepEqual(whats(`${harmless}\nUPDATE tasks SET body = '';`, context), ["changes rows"]);
  assert.equal(readingOf(`${harmless}\nVACUUM tasks;`).answered.harmless, 1);
});

test("refuses what a table of the release's own says that it has no word for", () => {
  const own = "CREATE TABLE pins (id uuid, n int);";
  for (const [action, words] of [
    ["ENABLE ROW LEVEL SECURITY", "ENABLE ROW LEVEL"],
    ["RENAME TO notes", "RENAME TO NOTES"],
    ["ALTER n SET STATISTICS 9", "ALTER N SET"],
  ]) {
    assert.deepEqual(whats(`${own} ALTER TABLE pins ${action};`), [
      `changes a table in a way the check does not know (${words})`,
    ]);
  }
  for (const action of [
    "DROP n CASCADE",
    "DROP CONSTRAINT IF EXISTS c",
    "ALTER n TYPE text",
    "ALTER n SET DEFAULT 1",
    "ALTER n DROP DEFAULT",
    "ALTER n SET NOT NULL",
    "ADD PRIMARY KEY (id)",
    "ADD UNIQUE (id, n) NOT DEFERRABLE",
    "ADD CHECK (scored(n)) NOT VALID",
    "ADD m int GENERATED ALWAYS AS (n * 2) STORED",
  ]) {
    assert.deepEqual(whats(`${own} ALTER TABLE pins ${action};`), [], action);
  }
  assert.deepEqual(whats("CREATE TABLE pins (id uuid STORAGE plain);"), [
    "makes a table in words the check does not know (STORAGE PLAIN)",
  ]);
});
