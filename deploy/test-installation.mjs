#!/usr/bin/env node
// Tests an installation the way its operator moves it (deploy/upgrading.md), against an image
// that is built already: CI runs it on the image of its run, and a developer on one built here
// (deploy/releasing.md, "Testing a move between releases").
//
// Usage: node deploy/test-installation.mjs upgrade --image REF [--from REF] [--back]
//
//   upgrade   Moves an installation up, and back where that is promised. The release before runs
//             `migrate`, `api` and `worker` on an empty database, and a little work is put in:
//             an administrator with a token, a project, a goal, a task with a comment and a
//             file, a page, a run with a report and a link, a decision that waits, an agent
//             account, and a secret sealed for it; and a round of writes makes, changes and
//             takes away what is listed below. The `migrate` of the image under test first
//             runs on a copy of that database, and the copy is compared with one left alone:
//             every row of every table must be there after it, with the value it had in every
//             column both schemas share, and a table or a column gone is a difference too. A
//             difference fails the test unless the list in this file answers for it, by table
//             and column, with the reason. The image then runs its `migrate` beside the running
//             roles, as a rollout does. From 0.9.0 on the release before, serving still, makes,
//             changes and takes away the same again, what it made before the move among it,
//             and each write must be answered as it was before the move. The image
//             then runs its own roles on the same database, where every read must answer what
//             was written, the file byte for byte and the secret opened with the same key.
//             From 0.9.0 on the release before then runs again, its `migrate` first as the
//             compose bundle runs it, on the database as the image left it: that `migrate` is
//             held to the same comparison, and the release to everything, what was made after
//             moving up among it, which it takes away in its turn (ADR-0344). Before 0.9.0 that
//             way back is not promised, and none of it is tried.
//
//   A round writes: a category, a team and who is in it, a person, their part on the project, a
//   token, a login let in; a goal, a task with a comment and a file, a page, a run with a report, a
//   link and a file, a decision and its answer; an agent account with a secret, a word to it, a
//   heartbeat, a session with its events and a wake to come; a plugin turned on and off, with rows
//   of a table of its own.
//   No round writes, so a migration that breaks one of these for the release before passes here
//   (scripts/check-migrations.mjs reads it all the same): a file on a page or on a decision, a page's
//   links, who follows a task; an account's invitation, its reports, a file with a word to it, a
//   secret offered to it or waiting for a yes, its places and its writers in a messenger; a plugin's
//   secrets, grants, links, records with their files, uploads, jobs, notices and events; the packs a
//   project connects; the accounts the console runs itself; an erasure; and the row of the
//   workspace itself.
//
//   --image REF   the image under test, which this host has: skillcdn-console:ci in CI, or one
//                 built with `docker build -f deploy/Dockerfile -t skillcdn-console:local .`
//   --from REF    the image of the release before. Unless said: the newest release the
//                 changelog of this checkout names that the registry of the releases has an
//                 image of. On the commit that versions a release the changelog names it first
//                 and its image is not published yet, so the one before it is taken.
//   --back        tries the way back whatever the release before is.
//
// It needs docker and Node.js, and nothing of this checkout but the changelog, the package's
// version and deploy/compose.yaml. Every container, network and volume is named for the run and
// removed when it ends, however it ends, and nothing is published beyond the loopback of this
// machine. Nobody signs in through a provider here: the two rows a sign-in would make, a person
// and what they present, are written into the database, and everything else goes over REST.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";

const USAGE = "usage: node deploy/test-installation.mjs upgrade --image REF [--from REF] [--back]";
const here = dirname(fileURLToPath(import.meta.url));
const REGISTRY_IMAGE = "ghcr.io/skillcdn/console";
/** The first release whose way back is promised (docs/specs/stability.md, "An installation"). */
const BACK_FROM = [0, 9, 0];

// Throwaway credentials of a run: they open a database and a console that live for the length
// of the test, on the loopback of this machine, and are never to be used for anything else.
// Each is one character repeated, so that nothing here reads as a secret.
const DATABASE_PASSWORD = "p".repeat(32);
const AUTH_SECRET = "s".repeat(48);
const PERSON_TOKEN = `cns_t_${"t".repeat(43)}`;
const AGENT_SESSION = `cns_a_${"a".repeat(43)}`;
const SEALED = "k".repeat(24);
// A provider nobody is sent to. It is what lets an agent account be made and a secret sealed.
const PROVIDER = { id: "i".repeat(20), secret: "x".repeat(20) };

// The work of an invented survey office, which every release must answer as it was written.
const PERSON = { login: "tide-surveys-dana", name: "Dana of Tidewater Surveys" };
const PROJECT = {
  key: "survey",
  name: "North channel survey",
  description: "Soundings of the north channel, charted before the dredging begins.",
};
const GOAL = { title: "A chart the pilots sail by", body: "Reached when the harbour signs it." };
const TASK = "Chart the north channel before the spring tides";
const TASK_BODY = "Two runs at slack water, a line every twenty metres, depths to the decimetre.";
const PAGE = {
  path: "guides/soundings",
  title: "How a sounding is taken",
  body: "Lower the lead until the line slackens, and read the mark at the water.",
};
const RUN = {
  agent: "the survey boat",
  report: "The first run is done: forty lines, the shoal off the east bank among them.",
  link: { url: "https://charts.example.test/north-channel", label: "The chart as it stands" },
  summary: "Both runs are charted, and the shoal is marked.",
};
const DECISION = {
  question: "Is the shoal off the east bank charted as a hazard?",
  body: "It dries at the lowest tides alone.",
  options: ["A hazard, marked", "A note in the margin"],
};
const COMMENT = "The soundings of the first run are attached.";
const LATER = "A second run, noted after the console moved up.";
const FILE_NAME = "soundings.bin";
// Every byte there is, so that a file kept as text somewhere on the way is seen.
const FILE = Uint8Array.from({ length: 1024 }, (_, at) => at % 256);
const PRODUCT = { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true };
const MACHINE = { name: "the survey boat", os: "Linux 6.12", user: "sounder" };
const heartbeatOf = (session) => ({
  state: "running",
  reason: "started",
  delivered: 0,
  session,
  machine: MACHINE,
  runner: "0.9.0",
  product: PRODUCT,
  offers: { models: [], efforts: [], steer: true, images: true, resume: true },
  running: { model: null, effort: null },
  sources: [],
  usage: [],
  reasonAt: new Date().toISOString(),
  signIn: null,
});
const AGENT = { handle: "sounder", name: "Sounder", login: "tide-surveys-sounder" };
const SECRET_NAME = "chart.key";

// The words by which the rounds of the installation's work are told apart: each makes one of
// what a round writes, whose names carry its word.
const ROUNDS = {
  before: "qone",
  kept: "qtwo",
  migrated: "qthree",
  up: "qfour",
  back: "qfive",
};
/**
 * Words that no compression makes short, as long as a body may be nearly. A value that a table
 * holds and an index does not is where the two differ: an index laid over a text refuses the
 * row that is longer than a third of its page, and is only met by one that is.
 */
const longText = (about, length = 18_000) => {
  let text = `${about}: `;
  for (let at = 0; text.length < length; at += 1) {
    text += createHash("sha512").update(`${about} ${at}`).digest("base64");
  }
  return text.slice(0, length);
};
// A plugin of the installation's own, which keeps rows in the console's tables and in a schema of
// its own (storage:sql), as the plain object a plugin's module gives.
const PLUGIN = "logbook";
const PLUGINS_AT = "/plugins";
const PLUGIN_FILES = {
  "package.json": JSON.stringify({
    private: true,
    dependencies: { "console-plugin-logbook": "1.0.0" },
  }),
  "node_modules/console-plugin-logbook/package.json": JSON.stringify({
    name: "console-plugin-logbook",
    version: "1.0.0",
    type: "module",
  }),
  "node_modules/console-plugin-logbook/console-plugin.json": JSON.stringify({
    key: PLUGIN,
    name: { en: "Logbook" },
    description: { en: "Keeps the boat's log, for the test of a move between releases." },
    pluginApi: 1,
    server: "server/index.js",
    migrations: "migrations",
    capabilities: ["storage:sql"],
  }),
  "node_modules/console-plugin-logbook/migrations/0001-init.sql":
    "create table lines (id bigint generated always as identity primary key, words text not null);\n",
  "node_modules/console-plugin-logbook/server/index.js": `
const anyObject = { "~standard": { version: 1, vendor: "test", validate: (value) => ({ value }) } };
const entries = {
  name: "entries", schema: anyObject, indexes: ["kind"], search: [], owner: null, project: "none",
  read: [], readOwn: [], history: true,
};
const words = { type: "text", max: 20_000, optional: false, positional: false };
const command = (args, run) => ({ kind: "command", about: "Of the log.", args, roles: null, run });
export default {
  pluginApi: 1, collections: [entries], queries: {}, endpoints: {}, on: {}, jobs: {}, upgrades: [],
  api: {}, onEnable: null, onDisable: null,
  commands: {
    keep: command({ words }, async (ctx, args) => {
      const record = await ctx.records(entries).create({ kind: "sounding", words: args.words });
      const line = await ctx.sql.query("insert into lines (words) values ($1) returning id", [args.words]);
      return { text: "kept", data: { id: record.id, line: String(line.rows[0].id) } };
    }),
    change: command({ id: words, line: words, words }, async (ctx, args) => {
      const record = await ctx.records(entries).update(args.id, { words: args.words });
      const line = await ctx.sql.query("update lines set words = $1 where id = $2::bigint", [args.words, args.line]);
      return { text: "changed", data: { words: record.data.words, lines: line.rowCount } };
    }),
    drop: command({ id: words, line: words }, async (ctx, args) => {
      await ctx.records(entries).archive(args.id);
      const line = await ctx.sql.query("delete from lines where id = $1::bigint", [args.line]);
      return { text: "dropped", data: { lines: line.rowCount } };
    }),
  },
};
`,
};

/** What went wrong, in a sentence for whoever reads the log of the run. */
class Failure extends Error {}

function say(line) {
  process.stdout.write(`${line}\n`);
}

function expect(condition, message) {
  if (!condition) {
    throw new Failure(message);
  }
}

/** Where two answers first differ, as a path into them, and what each says there. */
function firstDifference(expected, actual, path = "") {
  const inside = (value) => typeof value === "object" && value !== null;
  if (inside(expected) && inside(actual)) {
    for (const name of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      if (!isDeepStrictEqual(expected[name], actual[name])) {
        return firstDifference(expected[name], actual[name], `${path}/${name}`);
      }
    }
  }
  const shown = (value) => (JSON.stringify(value) ?? "nothing").slice(0, 300);
  return `at ${path || "/"}\n  expected ${shown(expected)}\n  found    ${shown(actual)}`;
}

function expectSame(actual, expected, what) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Failure(`${what} is not what it was, ${firstDifference(expected, actual)}`);
  }
}

function lastLines(text, count = 3) {
  return text.trim().split("\n").slice(-count).join("\n").trim();
}

/** Runs docker and gives back how it went; what it printed is kept, not shown. `input` is what it reads. */
function docker(args, options = {}) {
  const ran = spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeoutMs,
    input: options.input,
  });
  if (ran.error?.code === "ENOENT") {
    throw new Failure("docker is not installed, and the test runs everything in containers");
  }
  return {
    status: ran.status,
    timedOut: ran.error?.code === "ETIMEDOUT",
    stdout: ran.stdout ?? "",
    stderr: ran.stderr ?? "",
  };
}

/** Runs docker, and fails with `what` and docker's last words when it did not succeed. */
function mustDocker(args, what, options = {}) {
  const ran = docker(args, options);
  const why = ran.timedOut ? "it took too long" : lastLines(ran.stderr || ran.stdout);
  expect(ran.status === 0, `${what}: ${why || "docker said nothing"}`);
  return ran.stdout.trim();
}

// Everything a run makes is named after it and removed when it ends. A name is noted before the
// thing is made, so that a run that stops half-way leaves nothing either.
const run = `console-test-${Date.now().toString(36)}-${process.pid}`;
const made = { containers: [], volumes: [], networks: [] };

let cleaned = false;
function cleanUp() {
  if (cleaned) {
    return;
  }
  cleaned = true;
  if (made.containers.length > 0) docker(["rm", "-f", "-v", ...made.containers]);
  if (made.volumes.length > 0) docker(["volume", "rm", "-f", ...made.volumes]);
  if (made.networks.length > 0) docker(["network", "rm", ...made.networks]);
}

/** The end of what the containers of this run logged, for whoever reads why it failed. */
function showLogs() {
  for (const container of made.containers) {
    const logs = docker(["logs", "--tail", "25", container]);
    if (logs.status === 0) {
      say(`--- ${container}\n${lastLines(logs.stdout + logs.stderr, 25)}`);
    }
  }
}

/** A port of the loopback that nothing listens on right now. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Asks `attempt` until it answers something, for `seconds` at most. A `Failure` ends it at once. */
async function until(what, seconds, attempt) {
  const deadline = Date.now() + seconds * 1000;
  let last = "";
  for (;;) {
    try {
      const value = await attempt();
      if (value !== undefined) {
        return value;
      }
    } catch (error) {
      if (error instanceof Failure) {
        throw error;
      }
      last = `: ${error.cause?.message ?? error.message}`;
    }
    expect(Date.now() < deadline, `${what} did not happen within ${seconds} seconds${last}`);
    await sleep(500);
  }
}

/**
 * One request. `as` is the secret of who asks, presented as a bearer, or nobody; `body` is sent
 * as JSON and `form` as the parts of a form; the answer is read as JSON, or as bytes where
 * `bytes` says so.
 */
async function ask(url, { method = "GET", as, body, form, bytes = false, seconds = 15 } = {}) {
  const headers = { accept: bytes ? "*/*" : "application/json" };
  if (as !== undefined) headers.authorization = `Bearer ${as}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  // A timer of the request's own ends a request nothing answers. It also keeps this process
  // waiting for the answer: a connection to a port whose container is still starting can go
  // nowhere and hold nothing, and a process that waits on nothing else ends where it stands.
  const patience = new AbortController();
  const timer = setTimeout(
    () => patience.abort(new Error(`no answer within ${seconds} seconds`)),
    seconds * 1000,
  );
  let response;
  let read;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
      redirect: "manual",
      signal: patience.signal,
    });
    read = new Uint8Array(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
  let parsed;
  if (!bytes) {
    try {
      parsed = JSON.parse(new TextDecoder().decode(read));
    } catch {
      parsed = undefined;
    }
  }
  return {
    status: response.status,
    body: parsed,
    bytes: read,
    /** The release that answered, as every answer of the API says it. */
    version: response.headers.get("console-version"),
    // Never the text of an answer: one may hold a secret the console keeps.
    said: `${method} ${new URL(url).pathname} answered ${response.status} ${parsed?.error?.code ?? ""}`.trim(),
  };
}

// --- the releases ----------------------------------------------------------------------------

function versionOf(text) {
  const found = /(\d+)\.(\d+)\.(\d+)$/u.exec(text);
  return found === null ? undefined : found.slice(1, 4).map(Number);
}

/** Whether a release is another one or comes after it. */
function notBefore(version, other) {
  for (let at = 0; at < 3; at += 1) {
    if (version[at] !== other[at]) {
      return version[at] > other[at];
    }
  }
  return true;
}

/** Whether the way back from a release is promised: from 0.9.0 on, and not known for an image with no version to its name. */
function backIsPromised(version) {
  return version !== undefined && notBefore(version, BACK_FROM);
}

/** The image to move up from, on this host: the one named, or the newest release there is one of. */
function releaseBefore(from) {
  if (from !== undefined) {
    if (docker(["image", "inspect", from]).status !== 0) {
      mustDocker(
        ["pull", from],
        `the image to move up from, ${from}, is not on this host and could not be pulled`,
        { timeoutMs: 15 * 60_000 },
      );
    }
    return { image: from, name: `the release before (${from})`, version: versionOf(from) };
  }
  const changelog = readFileSync(join(here, "..", "packages", "console", "CHANGELOG.md"), "utf8");
  const versions = [...changelog.matchAll(/^## (\d+\.\d+\.\d+)\s*$/gmu)].map((match) => match[1]);
  expect(versions.length > 0, "packages/console/CHANGELOG.md names no release to move up from");
  // The newest few: a release is found among them, or the registry is not what it was.
  for (const version of versions.slice(0, 5)) {
    const image = `${REGISTRY_IMAGE}:${version}`;
    const asked = docker(["manifest", "inspect", image], { timeoutMs: 60_000 });
    if (asked.status === 0) {
      if (docker(["image", "inspect", image]).status !== 0) {
        say(`pulling ${image}`);
        mustDocker(["pull", image], `the image of the release before, ${image}, was not pulled`, {
          timeoutMs: 15 * 60_000,
        });
      }
      return { image, name: `the release before (${version})`, version: versionOf(version) };
    }
    if (!asked.timedOut && /manifest unknown|no such manifest|not found/iu.test(asked.stderr)) {
      say(`the registry has no image of ${version}, which this commit versions or follows closely`);
      continue;
    }
    const why = asked.timedOut ? "it did not answer within a minute" : lastLines(asked.stderr, 1);
    throw new Failure(
      `the registry of the releases did not say whether it has ${image}, so there is no release to move up from: ${why}. The test pulls the image of the release before, which is public, so it runs where that registry is reached; or name an image this host has with --from`,
    );
  }
  throw new Failure(
    `the registry of the releases has no image of the newest releases the changelog names: ${versions.slice(0, 5).join(", ")}`,
  );
}

// --- the installation ------------------------------------------------------------------------

const DATABASE = `${run}-database`;
/** Where the installation's plugin is kept, which every role is given to read. */
const PLUGINS = `${run}-plugins`;
const databaseUrl = (name) => `postgres://console:${DATABASE_PASSWORD}@${DATABASE}:5432/${name}`;
/** The installation's own database, which the roles serve. */
const SERVED = "console";
const DATABASE_URL = databaseUrl(SERVED);
// Copies of it that nothing serves, so that what a `migrate` did to one is all that tells it
// from the one left alone: the roles write to the database they serve the whole time. They stay
// until the run ends, as a board put aside by a restore does.
const KEPT = "console_kept";
const MOVED = "console_moved";
const LEFT = "console_left";

/** PostgreSQL as the bundle runs it, and a network for the roles. */
function startDatabase() {
  const compose = readFileSync(join(here, "compose.yaml"), "utf8");
  const image = /\$\{POSTGRES_IMAGE:-([^}\s]+)\}/u.exec(compose)?.[1];
  expect(image !== undefined, "deploy/compose.yaml names no image for the database");
  made.networks.push(run);
  mustDocker(["network", "create", run], "no network was made for the run");
  made.volumes.push(DATABASE);
  made.containers.push(DATABASE);
  mustDocker(
    [
      ...["run", "-d", "--init", "--name", DATABASE, "--network", run],
      ...["-v", `${DATABASE}:/var/lib/postgresql`],
      ...["-e", "POSTGRES_USER=console", "-e", "POSTGRES_DB=console"],
      ...["-e", `POSTGRES_PASSWORD=${DATABASE_PASSWORD}`],
      image,
    ],
    `the database ${image} did not start`,
    { timeoutMs: 15 * 60_000 },
  );
  return until("the database accepting connections", 90, async () => {
    // Asked over TCP: while the image sets the database up it answers on its socket alone.
    const asked = docker(["exec", DATABASE, "pg_isready", "-h", "127.0.0.1", "-U", "console"]);
    return asked.status === 0 ? true : undefined;
  });
}

/** Writes the installation's plugin where the roles read it, with the image's own Node.js. */
function installPlugin(image) {
  made.volumes.push(PLUGINS);
  mustDocker(["volume", "create", PLUGINS], "no volume was made for the plugin");
  const write = `
    const { mkdirSync, writeFileSync } = require("node:fs");
    const { dirname, join } = require("node:path");
    for (const [name, text] of Object.entries(JSON.parse(require("node:fs").readFileSync(0, "utf8")))) {
      const at = join("${PLUGINS_AT}", name);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, text);
    }`;
  mustDocker(
    [
      ...["run", "--rm", "-i", "--user", "0", "-v", `${PLUGINS}:${PLUGINS_AT}`],
      ...["--entrypoint", "node", image, "-e", write],
    ],
    "the plugin was not written",
    { input: JSON.stringify(PLUGIN_FILES) },
  );
}
/** What gives a role the plugin: the volume, for reading alone, and the variable that names it. */
const WITH_PLUGIN = ["-v", `${PLUGINS}:${PLUGINS_AT}:ro`, "-e", `PLUGINS_DIR=${PLUGINS_AT}`];

/** One statement at the database, and the first value it answers. Its values are this file's own, never anyone's input. */
function sql(statement, what) {
  return mustDocker(
    [
      ...["exec", DATABASE, "psql", "-U", "console", "-d", "console"],
      ...["-v", "ON_ERROR_STOP=1", "-q", "-A", "-t", "-c", statement],
    ],
    what,
  ).split("\n")[0];
}

/** A script at a database of the run, and what it printed. Its words are this file's own and the names of the schema, never anyone's input. */
function psql(database, script, what) {
  return mustDocker(
    [
      ...["exec", "-i", DATABASE, "psql", "-U", "console", "-d", database],
      ...["-v", "ON_ERROR_STOP=1", "-q", "-A", "-t", "-F", " ", "-f", "-"],
    ],
    what,
    { input: script },
  );
}

/**
 * A copy of a database of the run under another name. The one the roles serve is dumped and
 * read back, since a database in use is no template; a copy, which nothing serves, is one, and
 * a copy made of it holds the same rows to the last, where a second dump would hold what the
 * roles wrote meanwhile.
 */
function copyDatabase(from, name) {
  const dump = `/tmp/${name}.dump`;
  const at = ["exec", DATABASE];
  const user = ["-U", "console"];
  if (from !== SERVED) {
    mustDocker([...at, "createdb", ...user, "-T", from, name], `no copy of ${from} was made`);
    return;
  }
  mustDocker(
    [...at, "pg_dump", ...user, "-d", SERVED, "-Fc", "-f", dump],
    `the database was not dumped for the copy ${name}`,
  );
  mustDocker([...at, "createdb", ...user, "-T", "template0", name], `no database ${name} was made`);
  mustDocker(
    [...at, "pg_restore", ...user, "-d", name, "--exit-on-error", dump],
    `the dump was not read back into ${name}`,
  );
}

function migrate(release, when, database = SERVED) {
  const ran = docker([
    ...["run", "--rm", "--network", run, "-e", `DATABASE_URL=${databaseUrl(database)}`],
    ...[...WITH_PLUGIN, release.image, "migrate"],
  ]);
  expect(
    ran.status === 0,
    `migrate of ${release.name} ${when} failed with exit code ${ran.status}:\n${lastLines(ran.stdout + ran.stderr, 12)}`,
  );
  say(`   migrate of ${release.name} ${when}: done`);
}

// --- what a migrate keeps --------------------------------------------------------------------

// What a move takes away on purpose. A difference the comparison finds fails the test unless an
// entry here answers for it: `table`, and `column` for one column of it or none for the table
// as a whole, `why` it is meant, and `since`, the release whose migrations do it. An entry is
// read only where the release moved up from is before that one, so that it never excuses a loss
// a later release would make of the same name.
const ANSWERED = [];

const answersFor = (version) =>
  ANSWERED.filter(({ since }) => version === undefined || !notBefore(version, versionOf(since)));

const quoted = (name) => `"${name.replaceAll('"', '""')}"`;
/** A value as the database writes it out, or that there is none, as a digest of one length. */
const digestOf = (column) => `md5(coalesce('v' || ${quoted(column)}::text, 'n'))`;
const NOTHING = createHash("md5").update("n").digest("hex");

/**
 * The tables of a database with their columns, by name. PostgreSQL's own are left out, and the
 * record the migrations keep of themselves, which is the one thing every `migrate` writes to. A
 * partition is read through its table, which answers its rows wherever they lie.
 */
function tablesOf(database) {
  const answered = psql(
    database,
    `select coalesce(jsonb_agg(jsonb_build_array(n.nspname, c.relname, a.attname) order by n.nspname, c.relname, a.attnum), '[]')
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  where c.relkind in ('r', 'p') and not c.relispartition and n.nspname not in ('information_schema', 'drizzle') and n.nspname !~ '^pg_';
`,
    `the tables of ${database} were not read`,
  );
  const tables = new Map();
  for (const [schema, table, column] of JSON.parse(answered)) {
    const name = schema === "public" ? table : `${schema}.${table}`;
    if (!tables.has(name)) {
      tables.set(name, { from: `${quoted(schema)}.${quoted(table)}`, columns: [] });
    }
    tables.get(name).columns.push(column);
  }
  return tables;
}

/** Every row of the tables named, each as the digests of its columns named, in their order. */
function rowsOf(database, tables) {
  const names = [...tables.keys()];
  const script = names.map((name, at) => {
    const { from, columns } = tables.get(name);
    const row = columns.length === 0 ? "''" : columns.map(digestOf).join(" || ");
    return `select ${at}, count(*), coalesce(string_agg(${row}, ','), '') from ${from};\n`;
  });
  const rows = new Map();
  const answered = psql(database, script.join(""), `the rows of ${database} were not read`);
  for (const line of answered.split("\n").filter((each) => each !== "")) {
    const [at, count, digests = ""] = line.split(" ");
    const { columns } = tables.get(names[Number(at)]);
    const each = columns.length === 0 ? Array(Number(count)).fill("") : digests.split(",");
    rows.set(
      names[Number(at)],
      (digests === "" && columns.length > 0 ? [] : each).map((row) =>
        columns.map((_, column) => row.slice(column * 32, column * 32 + 32)),
      ),
    );
  }
  expect(rows.size === names.length, `not every table of ${database} answered its rows`);
  return rows;
}

/** What of `kept` is not in `moved`, a value counted as often as it is there. */
function lostOf(kept, moved) {
  const left = new Map();
  for (const value of moved) {
    left.set(value, (left.get(value) ?? 0) + 1);
  }
  return kept.filter((value) => {
    const count = left.get(value) ?? 0;
    if (count > 0) {
      left.set(value, count - 1);
    }
    return count === 0;
  });
}

/** The rows of a table by some of its columns, each row as one word. */
function by({ columns, rows }, names) {
  const at = names.map((name) => columns.indexOf(name));
  return rows.map((row) => at.map((column) => row[column]).join(""));
}

/**
 * What a table lost between `kept` and `moved`, by the columns `compared`: nothing where every
 * row it held is there with the values it had, rows added beside them or not. Rows gone are said
 * of the table; values changed are said of each column they changed in; and rows whose values
 * are all somewhere, and not together any more, of the table.
 */
function lossesOf(kept, moved, compared) {
  const lost = lostOf(by(kept, compared), by(moved, compared));
  const held = kept.rows.length;
  if (lost.length === 0) {
    return [];
  }
  if (moved.rows.length < held) {
    return [{ what: `${held - moved.rows.length} of its ${held} rows are gone` }];
  }
  const columns = compared
    .map((column) => ({ column, lost: lostOf(by(kept, [column]), by(moved, [column])).length }))
    .filter((each) => each.lost > 0)
    .map((each) => ({
      column: each.column,
      what: `${each.lost} of its ${held} values are not what they were`,
    }));
  return columns.length > 0
    ? columns
    : [{ what: `${lost.length} of its ${held} rows hold values that were in different rows` }];
}

/**
 * Holds a `migrate` to what the database held before it ran: `before` is the database left
 * alone, `after` the one it ran on. Every row of every table must be there with the value it
 * had in every column both have, and a table or a column that is gone is a difference as well.
 * A difference fails unless one of `answers` names its table, and its column where it is one
 * column's.
 */
function keeps(before, after, answers, who) {
  const was = tablesOf(before);
  const is = tablesOf(after);
  const both = new Map();
  for (const [name, table] of was) {
    const now = is.get(name);
    if (now !== undefined) {
      const columns = table.columns.filter((column) => now.columns.includes(column));
      both.set(name, { from: now.from, columns });
    }
  }
  const rowsBefore = rowsOf(before, was);
  const rowsAfter = rowsOf(after, both);
  const answerTo = (table, column) =>
    answers.find((each) => each.table === table && [undefined, column].includes(each.column));

  const differences = [];
  const empty = [];
  let count = 0;
  for (const [name, { columns }] of was) {
    const kept = { columns, rows: rowsBefore.get(name) };
    const held = kept.rows.length;
    count += held;
    if (held === 0) {
      empty.push(name);
    }
    const found = [];
    if (both.has(name)) {
      const moved = { columns: both.get(name).columns, rows: rowsAfter.get(name) };
      for (const column of columns.filter((each) => !moved.columns.includes(each))) {
        const valued = by(kept, [column]).filter((value) => value !== NOTHING).length;
        found.push({
          column,
          what: `the column is gone, which held a value in ${valued} of ${held} rows`,
        });
      }
      // A column whose change is answered is left out, and the rest compared again without it:
      // what else changed in the table is then found as if that column had never been.
      let compared = moved.columns;
      for (;;) {
        const losses = lossesOf(kept, moved, compared);
        const meant = losses.filter(
          ({ column }) => column !== undefined && answerTo(name, column) !== undefined,
        );
        found.push(...(meant.length > 0 ? meant : losses));
        if (meant.length === 0) {
          break;
        }
        compared = compared.filter((column) => !meant.some((each) => each.column === column));
      }
    } else {
      found.push({ what: `the table is gone, which held ${held} rows` });
    }
    for (const { column, what } of found) {
      const where = column === undefined ? name : `${name}.${column}`;
      differences.push({ where, what, answer: answerTo(name, column) });
    }
  }

  for (const { where, what, answer } of differences.filter((each) => each.answer !== undefined)) {
    say(`   ${where}: ${what}, which is meant: ${answer.why}`);
  }
  for (const answer of answers.filter((each) => !differences.some((d) => d.answer === each))) {
    const where = answer.column === undefined ? answer.table : `${answer.table}.${answer.column}`;
    say(`   the answer this test keeps for ${where} answers nothing in this move`);
  }
  const open = differences.filter((each) => each.answer === undefined);
  expect(
    open.length === 0,
    `${who} did not keep what the database held:\n${open
      .map(({ where, what }) => `  ${where}: ${what}`)
      .join(
        "\n",
      )}\n  A loss that is meant is answered in the list of deploy/test-installation.mjs, by table and column, with the reason.`,
  );
  say(
    `   ${who} kept every row, ${count} of them in ${was.size - empty.length} tables, with its value in every column both schemas have`,
  );
  if (empty.length > 0) {
    say(
      `   ${empty.length} tables hold no row here, so nothing is proved of them: ${empty.join(", ")}`,
    );
  }
}

/** A role of a release, `api` or `worker`, on the database of the run. */
function startRole(step, release, role, at) {
  const settings = {
    DATABASE_URL,
    PUBLIC_URL: at.base,
    AUTH_SECRET,
    GITHUB_CLIENT_ID: PROVIDER.id,
    GITHUB_CLIENT_SECRET: PROVIDER.secret,
  };
  const container = `${run}-${step}-${role}`;
  made.containers.push(container);
  mustDocker(
    [
      ...["run", "-d", "--name", container, "--network", run],
      ...Object.entries(settings).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
      ...(role === "api" ? ["-p", `127.0.0.1:${at.port}:11199`] : []),
      ...WITH_PLUGIN,
      ...[release.image, role],
    ],
    `the ${role} of ${release.name} did not start`,
  );
  return {
    container,
    role,
    what: `the ${role} of ${release.name}`,
    startedAt: Date.now(),
    listens: release.listens === true,
  };
}

/** Stops a role as a rollout does, and holds it to having run until then and to a clean exit. */
async function stopRole({ container, role, what, startedAt, listens }) {
  // A role that cannot start on what it finds has stopped by itself well within this time.
  await sleep(Math.max(0, startedAt + 10_000 - Date.now()));
  const state = (format) => mustDocker(["inspect", "--format", format, container], what);
  expect(state("{{.State.Running}}") === "true", `${what} stopped by itself`);
  if (role === "worker") {
    // A worker answers nothing that could be asked: its log says when it runs. A release from
    // 0.9.0 on listens for the signal by then; one before listened only once its first sweeps
    // were done, and a signal before that was lost and the container killed at the timeout.
    await until(`${what} saying that it runs`, 90, async () => {
      const logs = docker(["logs", container]);
      return /worker running|could not be found at start/u.test(logs.stdout + logs.stderr)
        ? true
        : undefined;
    });
  }
  mustDocker(["stop", "-t", "30", container], `${what} was not stopped`);
  const code = state("{{.State.ExitCode}}");
  if (listens) {
    expect(code === "0", `${what} did not shut down cleanly: exit code ${code}`);
  } else if (code !== "0") {
    say(
      `   ${what} ended with ${code} when it was stopped: a release before 0.9.0 may lose a signal that comes while it starts`,
    );
  }
}

async function ready(at, who) {
  await until(`GET /readyz of ${who} answering`, 90, async () => {
    const answer = await ask(`${at.base}/readyz`, { seconds: 3 });
    return answer.status === 200 ? true : undefined;
  });
}

/** The roles of a release, ready to answer. */
async function serve(step, release, at) {
  const api = startRole(step, release, "api", at);
  await ready(at, release.name);
  const worker = startRole(step, release, "worker", at);
  return {
    stop: async () => {
      await stopRole(worker);
      await stopRole(api);
    },
  };
}

const hashOf = (secret) => `encode(sha256(convert_to('${secret}', 'UTF8')), 'hex')`;
const api = (at, path) => `${at.base}/api/v1${path}`;
const inProject = (at, path) => api(at, `/projects/${PROJECT.key}${path}`);

/** A comment on the task with a file beside it, by the person. */
async function comment(at, taskId, body, file) {
  const form = new FormData();
  form.set("body", body);
  if (file !== undefined) {
    form.set("file", new File([file], FILE_NAME, { type: "application/octet-stream" }), FILE_NAME);
  }
  const answer = await ask(inProject(at, `/tasks/${taskId}/comments`), {
    method: "POST",
    as: PERSON_TOKEN,
    form,
  });
  expect(answer.status === 201, `no comment was written: ${answer.said}`);
  return answer.body;
}

/** Puts into the installation what its people would miss, and gives back what proves it is there. */
async function settle(at) {
  // What a first sign-in makes: the person, an administrator, and a token of theirs.
  const personId = sql(
    `insert into people (workspace_id, host, host_account_id, login, name, role, source, last_login_at) select id, 'gh', '4100001', '${PERSON.login}', '${PERSON.name}', 'admin', 'listed', now() from workspaces returning id`,
    "no person was written into the database",
  );
  expect(/^[0-9a-f-]{36}$/u.test(personId), "the installation has no workspace to put a person in");
  sql(
    `insert into tokens (person_id, name, token_hash) values ('${personId}', 'the upgrade test', ${hashOf(PERSON_TOKEN)})`,
    "no token was written into the database",
  );

  const post = (path, body) => ask(inProject(at, path), { method: "POST", as: PERSON_TOKEN, body });
  const project = await ask(api(at, "/projects"), {
    method: "POST",
    as: PERSON_TOKEN,
    body: PROJECT,
  });
  expect(project.status === 201, `no project was made: ${project.said}`);
  const goal = await post("/goals", GOAL);
  expect(goal.status === 201, `no goal was set: ${goal.said}`);
  const task = await post("/tasks", { title: TASK, body: TASK_BODY, goalId: goal.body.id });
  expect(task.status === 201, `no task was made: ${task.said}`);
  const written = await comment(at, task.body.id, COMMENT, FILE);
  const fileId = written.files?.[0]?.id;
  expect(typeof fileId === "string", "the comment was answered without its file");
  const page = await ask(inProject(at, `/docs/${encodeURIComponent(PAGE.path)}`), {
    method: "PUT",
    as: PERSON_TOKEN,
    body: { title: PAGE.title, body: PAGE.body },
  });
  expect(page.status === 201, `no page was written: ${page.said}`);
  // A run from its start to its end, and a question about the task that waits for a person.
  const begun = await post("/runs", { taskId: task.body.id, agent: RUN.agent });
  expect(begun.status === 201, `no run began: ${begun.said}`);
  const reported = await post(`/runs/${begun.body.id}/reports`, { body: RUN.report });
  expect(reported.status === 201, `the run's report was not taken: ${reported.said}`);
  const handedIn = await post(`/runs/${begun.body.id}/artifacts`, RUN.link);
  expect(handedIn.status === 201, `the run's link was not taken: ${handedIn.said}`);
  const ended = await post(`/runs/${begun.body.id}/end`, {
    status: "finished",
    summary: RUN.summary,
  });
  expect(ended.status === 200, `the run did not end: ${ended.said}`);
  const decision = await post("/decisions", {
    question: DECISION.question,
    body: DECISION.body,
    options: DECISION.options.map((label) => ({ label })),
    taskId: task.body.id,
  });
  expect(decision.status === 201, `no decision was raised: ${decision.said}`);

  const agent = await ask(api(at, "/agents"), {
    method: "POST",
    as: PERSON_TOKEN,
    body: { host: "gh", login: AGENT.login, handle: AGENT.handle, name: AGENT.name },
  });
  expect(agent.status === 201, `no agent account was made: ${agent.said}`);
  const sealed = await ask(api(at, `/agents/${AGENT.handle}/secrets/${SECRET_NAME}`), {
    method: "PUT",
    as: PERSON_TOKEN,
    body: { value: SEALED },
  });
  expect(sealed.status === 200, `no secret was sealed for the agent account: ${sealed.said}`);
  // What the account's own sign-in makes: a session of its command, which alone reads its secrets.
  sql(
    `insert into sessions (person_id, kind, name, token_hash, expires_at, last_seen_at) values ('${agent.body.person.id}', 'command', 'the upgrade test', ${hashOf(AGENT_SESSION)}, now() + interval '1 day', now())`,
    "no session of the agent account was written into the database",
  );
  return {
    personId,
    goalId: goal.body.id,
    taskId: task.body.id,
    fileId,
    runId: begun.body.id,
    decisionId: decision.body.id,
    comments: [COMMENT],
    events: [],
    wrote: [],
  };
}

/**
 * An answer without what differs from one round to the next: which one it was, when, under what
 * number, and the round's own word. What is left is what a release answers a write with.
 */
function plain(value, round) {
  if (Array.isArray(value)) {
    return value.map((each) => plain(each, round));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, each]) => [name, plain(each, round)]),
    );
  }
  if (typeof value === "number") {
    return "<number>";
  }
  return typeof value === "string"
    ? value
        .replaceAll(round, "<round>")
        // The digest of a file, each round's its own.
        .replaceAll(/\b[0-9a-f]{64}\b/gu, "<digest>")
        .replaceAll(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu, "<id>")
        .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/gu, "<moment>")
    : value;
}

/** Writes to the installation in one round, under `who`: each write must be taken, and what it was answered is kept. */
function writer(at, round, who) {
  const answers = [];
  const write = async (what, method, path, body, { as = PERSON_TOKEN, form } = {}) => {
    const answer = await ask(api(at, path), { method, as, body, form, seconds: 60 });
    expect(
      answer.status >= 200 && answer.status < 300,
      `${what} is refused under ${who}: ${answer.said}`,
    );
    answers.push([what, answer.status, plain(answer.body, round)]);
    return answer.body;
  };
  const survey = (what, method, path, body, more) =>
    write(what, method, `/projects/${PROJECT.key}${path}`, body, more);
  return { answers, write, survey };
}

const roundToken = (kind, round) => `cns_${kind}_${round.padEnd(43, "z")}`;
/** A file of a round, longer than a page of the database and like no other. */
const roundFile = (round) => new TextEncoder().encode(longText(`the file of ${round}`, 40_000));

/** Makes what a round writes (the head of this file), and says what each was answered. */
async function make(at, held, round, who) {
  const { answers, write, survey } = writer(at, round, who);
  // Who signs in through a provider is written as a sign-in writes them, by the release's own columns.
  const personId = sql(
    `insert into people (workspace_id, host, host_account_id, login, name, role, source, last_login_at) select id, 'gh', '${Object.values(ROUNDS).indexOf(round) + 4_200_000}', 'tide-${round}', 'Ivo ${round}', 'member', 'listed', now() from workspaces returning id`,
    `no second person was written under ${who}`,
  );
  sql(
    `insert into tokens (person_id, name, token_hash) values ('${personId}', 'the upgrade test', ${hashOf(roundToken("t", round))})`,
    `no token of the second person was written under ${who}`,
  );
  const category = `depths-${round}`;
  const team = `crew-${round}`;
  await write("a category made", "POST", "/categories", { key: category, name: `Depths ${round}` });
  await write("a team made", "POST", "/teams", { key: team, name: `Crew ${round}` });
  await write("a member put into the team", "POST", `/teams/${team}/members`, { personId });
  await survey("a member put on the project", "POST", "/members", { personId });
  const listing = await write("a login let in", "POST", "/listings", {
    host: "gh",
    login: `tide-${round}-later`,
  });
  const goal = await survey("a goal set", "POST", "/goals", {
    title: `The tide tables of ${round}`,
    body: longText("the goal"),
    category,
  });
  const task = await survey("a task made", "POST", "/tasks", {
    title: `Sound the east bank, ${round}`,
    body: longText("the task"),
    goalId: goal.id,
    category,
    priority: "high",
    workerIds: [personId],
    reviewerId: held.personId,
    links: [{ url: `https://charts.example.test/${round}`, label: "The chart" }],
  });
  const parts = (words) => {
    const form = new FormData();
    if (words !== undefined) {
      form.set("body", words);
    }
    form.set("file", new File([roundFile(round)], FILE_NAME, { type: "application/octet-stream" }));
    return { form };
  };
  const comment = await survey(
    "a comment written, with a file",
    "POST",
    `/tasks/${task.id}/comments`,
    undefined,
    parts(longText("the comment")),
  );
  const page = encodeURIComponent(`guides/${round}`);
  await survey("a page written", "PUT", `/docs/${page}`, {
    title: `The page of ${round}`,
    body: longText("the page"),
  });
  const ran = await survey("a run begun", "POST", "/runs", { taskId: task.id, agent: RUN.agent });
  await survey("a report of the run", "POST", `/runs/${ran.id}/reports`, {
    body: longText("the report"),
  });
  await survey("a link handed in", "POST", `/runs/${ran.id}/artifacts`, RUN.link);
  await survey("a file handed in", "POST", `/runs/${ran.id}/files`, undefined, parts());
  const decision = await survey("a decision raised", "POST", "/decisions", {
    question: `Is the bank of ${round} a hazard?`,
    body: longText("the decision"),
    options: DECISION.options.map((label) => ({ label })),
    taskId: task.id,
  });
  const handle = `lead-${round}`;
  const account = await write("an agent account made", "POST", "/agents", {
    host: "gh",
    login: `tide-lead-${round}`,
    handle,
    name: `Lead ${round}`,
  });
  const as = roundToken("a", round);
  sql(
    `insert into sessions (person_id, kind, name, token_hash, expires_at, last_seen_at) values ('${account.person.id}', 'command', 'the upgrade test', ${hashOf(as)}, now() + interval '1 day', now())`,
    `no session of the second agent account was written under ${who}`,
  );
  await write("a secret sealed", "PUT", `/agents/${handle}/secrets/${SECRET_NAME}`, {
    value: SEALED,
  });
  await write("something said to the account", "POST", `/agents/${handle}/signals`, {
    kind: "tell",
    text: longText("the word", 7_000),
  });
  const session = await write(
    "a session of the account begun",
    "POST",
    "/agents/me/sessions",
    { product: PRODUCT, model: null, effort: null, resumed: false, machine: MACHINE },
    { as },
  );
  await write("a heartbeat of its runner", "PUT", "/agents/me/runner", heartbeatOf(session.id), {
    as,
  });
  await write(
    "a session's events",
    "POST",
    `/agents/me/sessions/${session.id}/events`,
    {
      events: [
        { n: 1, kind: "status", at: new Date().toISOString(), text: "at work" },
        { n: 2, kind: "assistant", at: new Date().toISOString(), text: longText("the turn") },
      ],
    },
    { as },
  );
  await write(
    "a wake of its own to come",
    "POST",
    "/agents/me/wakes",
    {
      text: "Look at the tide again.",
      at: new Date(Date.now() + 86_400_000).toISOString(),
      key: `tide-${round}`,
    },
    { as },
  );
  await write("a plugin turned on", "POST", `/plugins/${PLUGIN}/enable`, {
    consent: ["storage:sql"],
    board: null,
    projects: "all",
  });
  const kept = await write("a plugin's rows made", "POST", `/plugins/${PLUGIN}/commands/keep`, {
    args: { words: longText("the log") },
  });
  held.wrote.push({
    round,
    taskId: task.id,
    title: `Sound the east bank, ${round}`,
    fileId: comment.files[0].id,
    runId: ran.id,
  });
  return {
    answers,
    round,
    as,
    category,
    team,
    page,
    handle,
    personId,
    listingId: listing.id,
    goalId: goal.id,
    taskId: task.id,
    runId: ran.id,
    decision,
    accountId: account.person.id,
    sessionId: session.id,
    log: kept.data,
  };
}

/** Changes everything a round made, and says what each change was answered. */
async function change(at, held, things, who) {
  const { round, as } = things;
  const { answers, write, survey } = writer(at, round, who);
  await write("a category renamed", "PATCH", `/categories/${things.category}`, {
    name: `Soundings ${round}`,
    color: "blue",
  });
  await write("a team renamed", "PATCH", `/teams/${things.team}`, { name: `Hands ${round}` });
  await survey("a member's part changed", "PATCH", `/members/${things.personId}`, {
    role: "owner",
  });
  await write("a member's title and manager", "PATCH", `/people/${things.personId}`, {
    title: "Reads the lead",
    managerId: held.personId,
  });
  await survey("a goal changed", "PATCH", `/goals/${things.goalId}`, {
    state: "active",
    body: longText("the goal again"),
  });
  await survey("a task changed", "PATCH", `/tasks/${things.taskId}`, {
    state: "in_progress",
    body: longText("the task again"),
    priority: "urgent",
  });
  await survey("a page written over", "PUT", `/docs/${things.page}`, {
    title: `The page of ${round}`,
    body: longText("the page again"),
  });
  await survey("a decision's words changed", "PATCH", `/decisions/${things.decision.id}`, {
    body: longText("the decision again"),
  });
  await survey("a decision answered", "POST", `/decisions/${things.decision.id}/answer`, {
    option: things.decision.options[0].id,
    note: "It dries at the lowest tides.",
  });
  await survey("a run ended", "POST", `/runs/${things.runId}/end`, {
    status: "finished",
    summary: RUN.summary,
  });
  await write("an agent account changed", "PATCH", `/agents/${things.handle}`, {
    title: "Heaves the lead",
    accounts: { github: `lead-${round}` },
    dayStart: "08:00",
    dayEnd: "17:00",
  });
  await write("a secret sealed anew", "PUT", `/agents/${things.handle}/secrets/${SECRET_NAME}`, {
    value: `${SEALED}2`,
  });
  await write(
    "a session ended",
    "POST",
    `/agents/me/sessions/${things.sessionId}/end`,
    { how: "stopped" },
    { as },
  );
  await write("what was told, read", "POST", "/notifications/read", { all: true });
  await write("a plugin's rows changed", "POST", `/plugins/${PLUGIN}/commands/change`, {
    args: { ...things.log, words: longText("the log again") },
  });
  return answers;
}

/** Takes away everything a round made, as far as the board lets a thing go, and says what that was answered. */
async function remove(at, things, who) {
  const { round, as } = things;
  const { answers, write, survey } = writer(at, round, who);
  await survey("a task out of its goal and category", "PATCH", `/tasks/${things.taskId}`, {
    category: null,
    goalId: null,
  });
  await survey("a goal out of its category", "PATCH", `/goals/${things.goalId}`, {
    category: null,
    state: "dropped",
  });
  await write("a category removed", "DELETE", `/categories/${things.category}`);
  await survey("a task put away", "POST", `/tasks/${things.taskId}/archive`);
  await survey("a page put away", "POST", `/docs/${things.page}/archive`);
  await write(
    "a member out of the team",
    "DELETE",
    `/teams/${things.team}/members/${things.personId}`,
  );
  await write("a team removed", "DELETE", `/teams/${things.team}`);
  await survey("a member off the project", "DELETE", `/members/${things.personId}`);
  await write("a token given up", "DELETE", "/me/token", undefined, { as: roundToken("t", round) });
  await write("a person taken out", "PATCH", `/people/${things.personId}`, {
    status: "deactivated",
  });
  await write("a login let in no more", "DELETE", `/listings/${things.listingId}`);
  await write("a secret removed", "DELETE", `/agents/${things.handle}/secrets/${SECRET_NAME}`);
  await write("a wake taken back", "DELETE", `/agents/me/wakes/tide-${round}`, undefined, { as });
  await write("an agent account taken out", "PATCH", `/people/${things.accountId}`, {
    status: "deactivated",
  });
  await write("a plugin's rows dropped", "POST", `/plugins/${PLUGIN}/commands/drop`, {
    args: things.log,
  });
  await write("a plugin turned off", "POST", `/plugins/${PLUGIN}/disable`);
  await write("everything the plugin kept removed", "POST", `/plugins/${PLUGIN}/purge`, {
    confirm: PLUGIN,
  });
  return answers;
}

/**
 * One round whole: each thing made, changed and taken away again. Held to `asBefore`, what the
 * same release answered on the schema of its own, where that is given: write by write, the same
 * answer but for which one it was and when.
 */
async function round(at, held, name, who, asBefore) {
  const things = await make(at, held, name, who);
  const said = {
    make: things.answers,
    change: await change(at, held, things, who),
    remove: await remove(at, things, who),
  };
  for (const step of asBefore === undefined ? [] : Object.keys(said)) {
    answeredAs(said[step], asBefore[step], who);
  }
  return said;
}

/** Holds the answers of some writes to those the same writes had before the move. */
function answeredAs(said, before, who) {
  for (const [at, [what, ...answer]] of said.entries()) {
    expectSame(answer, before[at].slice(1), `the answer to ${what} under ${who}`);
  }
}

/**
 * Holds a release to what the installation held: the person and their token, the project, the
 * goal, the task, its comments, the file byte for byte, the page, the run, the decision that
 * waits, the agent account, the secret sealed for it, and every event of the project's record
 * seen so far.
 */
async function holds(at, held, who) {
  const me = await ask(api(at, "/me"), { as: PERSON_TOKEN });
  expect(
    me.status === 200 && me.body?.person?.id === held.personId,
    `the person's token does not sign them in under ${who}: ${me.said}`,
  );
  const projects = await ask(api(at, "/projects"), { as: PERSON_TOKEN });
  expectSame(
    projects.body?.items?.map(({ key, name, description }) => [key, name, description]),
    [[PROJECT.key, PROJECT.name, PROJECT.description]],
    `the projects under ${who}`,
  );
  const read = (path) => ask(inProject(at, path), { as: PERSON_TOKEN });
  const goal = await read(`/goals/${held.goalId}`);
  expectSame([goal.body?.title, goal.body?.body], [GOAL.title, GOAL.body], `the goal under ${who}`);
  const task = await read(`/tasks/${held.taskId}`);
  expect(task.status === 200, `the task is not answered under ${who}: ${task.said}`);
  expectSame(
    [task.body.title, task.body.body, task.body.goalId],
    [TASK, TASK_BODY, held.goalId],
    `the task under ${who}`,
  );
  const page = await read(`/docs/${encodeURIComponent(PAGE.path)}`);
  expectSame(
    [page.body?.title, page.body?.body, page.body?.version],
    [PAGE.title, PAGE.body, 1],
    `the page under ${who}`,
  );
  const ran = await read(`/runs/${held.runId}`);
  expectSame(
    [
      ran.body?.status,
      ran.body?.agent,
      ran.body?.summary,
      ran.body?.reports?.map((each) => each.body),
      ran.body?.artifacts?.map(({ url, label }) => [url, label]),
    ],
    ["finished", RUN.agent, RUN.summary, [RUN.report], [[RUN.link.url, RUN.link.label]]],
    `the run under ${who}`,
  );
  const decision = await read(`/decisions/${held.decisionId}`);
  expectSame(
    [
      decision.body?.question,
      decision.body?.body,
      decision.body?.options?.map(({ label }) => label),
      decision.body?.answer,
    ],
    [DECISION.question, DECISION.body, DECISION.options, null],
    `the decision that waits under ${who}`,
  );
  const comments = await ask(inProject(at, `/tasks/${held.taskId}/comments`), {
    as: PERSON_TOKEN,
  });
  expect(comments.status === 200, `the comments are not answered under ${who}: ${comments.said}`);
  expectSame(
    comments.body.items.map(({ body, author, files }) => [
      body,
      author.id,
      files.map(({ id, file }) => [id, file.name, file.size]),
    ]),
    held.comments.map((body) => [
      body,
      held.personId,
      body === COMMENT ? [[held.fileId, FILE_NAME, FILE.length]] : [],
    ]),
    `the task's comments under ${who}`,
  );
  const file = await ask(inProject(at, `/files/${held.fileId}`), {
    as: PERSON_TOKEN,
    bytes: true,
  });
  expect(
    file.status === 200 && isDeepStrictEqual(file.bytes, FILE),
    `the file of the comment is not what was handed in under ${who}: ${file.said}, ${file.bytes.length} bytes`,
  );

  const agents = await ask(api(at, "/agents"), { as: PERSON_TOKEN });
  expectSame(
    agents.body?.items
      ?.filter(({ person }) => person.handle === AGENT.handle)
      .map(({ person, manager }) => [person.handle, person.name, manager?.id]),
    [[AGENT.handle, AGENT.name, held.personId]],
    `the agent accounts under ${who}`,
  );
  const listed = await ask(api(at, `/agents/${AGENT.handle}/secrets`), { as: PERSON_TOKEN });
  expectSame(
    listed.body?.items?.map(({ name, seeded }) => [name, seeded]),
    [[SECRET_NAME, true]],
    `the secrets ${who} lists of the agent account`,
  );
  // The one read that opens what was sealed: the deployment's key and the row must both be there.
  const opened = await ask(api(at, `/agents/me/secrets/${SECRET_NAME}`), { as: AGENT_SESSION });
  expect(
    opened.status === 200 && opened.body?.value === SEALED,
    `the secret sealed for the agent account does not open under ${who}: ${opened.said}`,
  );

  // What every round of work left on the board, whichever release wrote it.
  for (const one of held.wrote) {
    const wrote = await read(`/tasks/${one.taskId}`);
    expectSame(
      [wrote.body?.title, wrote.body?.body?.length],
      [one.title, longText("").length],
      `the task of the round ${one.round} under ${who}`,
    );
    const beside = await ask(inProject(at, `/files/${one.fileId}`), {
      as: PERSON_TOKEN,
      bytes: true,
    });
    expect(
      beside.status === 200 && isDeepStrictEqual(beside.bytes, roundFile(one.round)),
      `the file of the round ${one.round} is not what was handed in under ${who}: ${beside.said}`,
    );
    const itsRun = await read(`/runs/${one.runId}`);
    expectSame(
      itsRun.body?.reports?.map((each) => each.body),
      [longText("the report")],
      `the report of the round ${one.round} under ${who}`,
    );
  }

  const record = await ask(inProject(at, "/events?after=0"), { as: PERSON_TOKEN });
  const events = record.body?.items?.map((item) => item.id) ?? [];
  const lost = held.events.filter((id) => !events.includes(id));
  expect(
    record.status === 200 && events.length > 0 && lost.length === 0,
    `${lost.length} events of the project's record are gone under ${who}: ${record.said}`,
  );
  held.events = events;
  return me.version;
}

async function upgrade({ image, from, back }) {
  const before = releaseBefore(from);
  // The image under test is held to a clean end of its roles, and so is a release from 0.9.0 on.
  before.listens = backIsPromised(before.version);
  const under = { image, name: `the image under test (${image})`, listens: true };
  const port = await freePort();
  const at = { base: `http://127.0.0.1:${port}`, port };
  const release = JSON.parse(
    readFileSync(join(here, "..", "packages", "console", "package.json"), "utf8"),
  ).version;
  const promised = backIsPromised(before.version);
  await startDatabase();
  installPlugin(image);

  say(`1. An installation under ${before.name}`);
  migrate(before, "on an empty database");
  const first = await serve("before", before, at);
  const held = await settle(at);
  const was = await holds(at, held, before.name);
  say(
    `   it answers as ${was}: a person, a project, a goal, a task with a comment and a file, a page, a run, a decision that waits, an agent account and a secret sealed for it`,
  );
  const asBefore = await round(at, held, ROUNDS.before, before.name);
  const count = Object.values(asBefore).flat().length;
  // And one of each that is there while the database moves.
  const kept = await make(at, held, ROUNDS.kept, before.name);
  say(`   it made, changed and took away what a round writes, in ${count} writes`);

  say(`2. Moving up to ${under.name}`);
  // First on a copy nothing serves, beside a copy left alone: what tells the two apart is what
  // this `migrate` did, and nothing a role wrote meanwhile.
  copyDatabase(SERVED, KEPT);
  copyDatabase(KEPT, MOVED);
  migrate(under, "on a copy of the database", MOVED);
  keeps(KEPT, MOVED, answersFor(before.version), `the migrate of ${under.name}`);
  // A rollout migrates first and rolls the roles after: those of the release before keep
  // serving on the migrated database meanwhile (deploy/README.md, "Rollout contract").
  migrate(under, "beside the running roles");
  if (promised || back) {
    await ready(at, before.name);
    const who = `${before.name} on the migrated database`;
    await holds(at, held, who);
    answeredAs(await change(at, held, kept, who), asBefore.change, who);
    answeredAs(await remove(at, kept, who), asBefore.remove, who);
    await round(at, held, ROUNDS.migrated, who, asBefore);
    await holds(at, held, who);
    say(
      `   the release before still serves everything on the migrated database, and its ${count} writes are answered as before the move`,
    );
  }
  await first.stop();
  const up = await serve("up", under, at);
  const now = await holds(at, held, under.name);
  expect(
    now === release,
    `the image answers as ${now}, and this checkout is ${release}: the image under test is built from the commit at hand`,
  );
  await comment(at, held.taskId, LATER);
  held.comments.push(LATER);
  if (!promised && !back) {
    // The writes of a round, once more: what the release before made is this one's to change.
    await change(at, held, kept, under.name);
    await remove(at, kept, under.name);
  }
  // One of each that this image makes, for the release before to find.
  const later = await make(at, held, ROUNDS.up, under.name);
  await change(at, held, later, under.name);
  await holds(at, held, under.name);
  say(`   it answers as ${now}, and every read answers what the installation was given`);
  await up.stop();

  if (!promised && !back) {
    say(
      `3. Moving back is promised from 0.9.0 on, and ${before.name} is before it: not tried (--back tries it anyway)`,
    );
    return;
  }
  say(`3. Moving back to ${before.name}`);
  // The bundle runs `migrate` of the image it is told before its roles, so moving back runs the
  // one of the release before on a schema that may be newer than it knows.
  // No role runs now, so the database itself is compared with a copy of what it was.
  copyDatabase(SERVED, LEFT);
  migrate(before, "on the database as the image left it");
  keeps(LEFT, SERVED, [], `the migrate of ${before.name}`);
  const again = await serve("back", before, at);
  const then = await holds(at, held, `${before.name} after moving back`);
  expect(then === was, `the release moved back to answers as ${then}, and was ${was}`);
  const who = `${before.name} after moving back`;
  answeredAs(await remove(at, later, who), asBefore.remove, who);
  await round(at, held, ROUNDS.back, who, asBefore);
  await holds(at, held, who);
  say(
    `   everything is there, what was made after moving up too, and its ${count} writes are answered as before the move`,
  );
  await again.stop();
}

// --- the run ---------------------------------------------------------------------------------

const commands = { upgrade };
let args;
try {
  args = parseArgs({
    options: {
      image: { type: "string" },
      from: { type: "string" },
      back: { type: "boolean", default: false },
    },
    allowPositionals: true,
  });
} catch (error) {
  args = { error };
}
const command = args.positionals?.length === 1 ? commands[args.positionals[0]] : undefined;
if (command === undefined || args.values.image === undefined) {
  process.stderr.write(`${args.error === undefined ? "" : `${args.error.message}\n`}${USAGE}\n`);
  process.exit(64);
}

// Whatever ends the run, what it made is removed on the way out: the end of the test, a failure,
// a signal, or a process that ends where nobody expected it to.
process.on("exit", cleanUp);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(130));
}

try {
  expect(
    docker(["image", "inspect", args.values.image]).status === 0,
    `this host has no image ${args.values.image}: build it first, docker build -f deploy/Dockerfile -t ${args.values.image} .`,
  );
  await command(args.values);
  say(`passed: ${args.positionals[0]} of ${args.values.image}`);
} catch (error) {
  process.exitCode = 1;
  showLogs();
  // A failure of the test says what it found; anything else is a fault of this script.
  const why = error instanceof Failure ? error.message : (error.stack ?? String(error));
  process.stderr.write(`test-installation: ${args.positionals[0]} failed: ${why}\n`);
}
