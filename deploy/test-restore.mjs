#!/usr/bin/env node
// Tests that a restore never loses the board that is live (deploy/restore.sh, upgrading.md,
// "Restoring a backup"), on an installation of its own: the files of this checkout in a folder
// made for the run, the image that is named, and the database compose.yaml names.
//
// Usage: node deploy/test-restore.mjs --image REF [refuses] [copy] [signals] [kills] [once] [rests] [two] [undo]
//
//   --image REF   the console's image, which this host has: skillcdn-console:ci in CI, or one
//                 built with `docker build -f deploy/Dockerfile -t skillcdn-console:local .`
//   the names     the parts to run, on an installation of their own, in the order above whatever
//                 the order they are named in; all of them unless named
//
// The backup is taken with the commands of the guide, read out of it. Then the script is run
// where it must refuse, is stopped after every step that changes something, by a kill nothing
// can answer and by a signal it can, and is run again; and each time the test asks the database
// which board is live and whether the other is whole. Which board is which is told by a table
// of the test's own, written to after the backup.
//
// It needs docker, Node.js and bash. Every container, network and volume is of a compose
// project named for the run and is removed when it ends, however it ends.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const USAGE =
  "usage: node deploy/test-restore.mjs --image REF [refuses] [copy] [signals] [kills] [once] [rests] [two] [undo]";
const here = dirname(fileURLToPath(import.meta.url));
const project = `console-restore-${Date.now().toString(36)}-${process.pid}`;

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

// In the order they are run. `undo` is last: it ends with the board of before given up, by the
// command that gives its room back, and every part begins with that board.
const PARTS = { refuses, copy, signals, kills, once, rests, two, undo };
let image;
let named = [];
try {
  const args = parseArgs({ options: { image: { type: "string" } }, allowPositionals: true });
  image = args.values.image;
  named = args.positionals;
} catch (error) {
  process.stderr.write(`${error.message}\n`);
}
if (image === undefined || named.some((name) => PARTS[name] === undefined)) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(64);
}

/**
 * The bash that runs the scripts, and the directories of its tools. On Windows it is git's own,
 * where another of that name may be a different system's (scripts/install.test.mjs).
 */
function findBash() {
  if (process.platform !== "win32") {
    return { bash: "bash", tools: [] };
  }
  const home = join(
    execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(),
    "..",
    "..",
    "..",
  );
  return {
    bash: join(home, "usr", "bin", "bash.exe"),
    tools: [join(home, "usr", "bin"), join(home, "mingw64", "bin")],
  };
}

const { bash, tools } = findBash();
const root = realpathSync(mkdtempSync(join(tmpdir(), "restore-"))).replaceAll("\\", "/");
// A space in the path, which every command the scripts print has to survive.
const folder = `${root}/its deploy`;
mkdirSync(`${root}/bin`);
mkdirSync(`${folder}/packs`, { recursive: true });
for (const file of ["compose.yaml", "install.sh", "restore.sh"]) {
  copyFileSync(join(here, file), `${folder}/${file}`);
}

// The docker the script finds: the host's own, which counts the calls that change something and
// stops the script once so many were made, does as if one of them had failed or as if it had been
// done, waits at one until it is let go on, or lets somebody sign in to the live board as the
// backup is being restored.
const DOCKER = `#!/usr/bin/env bash
case "$*" in
  *" dropdb "* | *" createdb "* | *"pg_restore -U"* | *VERBOSITY=verbose* | *pg_terminate_backend* | *"begin; alter database"* | "compose stop api"* | "compose up "*) changes=true ;;
  *) changes=false ;;
esac
if [ -n "\${RIG_SIGNAL:-}" ] && [ ! -e "$RIG/stopped" ]; then
  if [ "$(wc -l <"$RIG/changes")" -ge "$RIG_AFTER" ]; then
    : >"$RIG/stopped"
    kill "-$RIG_SIGNAL" "$(cat "$RIG/script")"
    [ "$RIG_SIGNAL" = KILL ] || exit 0
    exit 1
  fi
fi
! $changes || echo "$*" >>"$RIG/changes"
if [ -n "\${RIG_FAILS:-}" ] && [[ "$*" =~ $RIG_FAILS ]]; then
  echo "the rig fails this one" >&2
  exit 1
fi
if [ -n "\${RIG_HOLDS:-}" ] && [[ "$*" =~ $RIG_HOLDS ]]; then
  : >"$RIG/held"
  for time in $(seq 1 540); do [ ! -e "$RIG/go" ] || break; sleep 1; done
fi
if [ -n "\${RIG_SKIPS:-}" ]; then
  case "$*" in *"$RIG_SKIPS"*) exit 0 ;; esac
fi
case "$*" in
  *"pg_restore -U"*)
    [ -z "\${RIG_GUEST:-}" ] || "$RIG_DOCKER" compose exec -d postgres psql -U console -d console -c "select pg_sleep(600)" ;;
esac
exec "$RIG_DOCKER" "$@"
`;
writeFileSync(`${root}/bin/docker`, DOCKER);
chmodSync(`${root}/bin/docker`, 0o755);

const env = {
  ...process.env,
  PATH: [`${root}/bin`, ...tools, process.env.PATH].join(delimiter),
  COMPOSE_PROJECT_NAME: project,
  MSYS_NO_PATHCONV: "1",
  RIG: root,
};
for (const name of ["CONSOLE_IMAGE", "CONSOLE_PORT", "CONSOLE_BIND", "POSTGRES_PASSWORD"]) {
  delete env[name];
}

/** Runs a line of bash in the installation's folder. What it said is kept, on both streams. */
function shell(line, more = {}, input = undefined) {
  const ran = spawnSync(bash, ["-c", line], {
    cwd: folder,
    env: { ...env, ...more },
    encoding: "utf8",
    input,
    maxBuffer: 64 * 1024 * 1024,
    // A hang, and not a machine that is busy: nothing here takes a tenth of it on one that is not.
    timeout: 30 * 60_000,
  });
  return { status: ran.status, said: `${ran.stdout ?? ""}${ran.stderr ?? ""}` };
}

function must(line, what, input) {
  const ran = shell(line, {}, input);
  expect(ran.status === 0, `${what}:\n${ran.said}`);
  return ran.said;
}

const docker = shell("command -v docker", { PATH: [...tools, process.env.PATH].join(delimiter) });
expect(docker.status === 0, "docker is not installed");
env.RIG_DOCKER = docker.said.trim();

/** Runs restore.sh, which writes down its process first, so that the rig can stop it. */
function restore(argv, more = {}) {
  rmSync(`${root}/stopped`, { force: true });
  writeFileSync(`${root}/changes`, "");
  const line = `echo $$ >"$RIG/script"; exec bash "$RIG/its deploy/restore.sh" ${argv}`;
  return shell(line, more);
}

function restores(argv, what, more) {
  const ran = restore(argv, more);
  expect(ran.status === 0, `${what} ended with ${ran.status}:\n${ran.said}`);
  return ran.said;
}

/** One question at a database, answered a line a row. */
function ask(database, question) {
  return must(
    `docker exec -i "$RIG_BOX" psql -X -q -At -U console -d ${database} -v ON_ERROR_STOP=1`,
    `${database} did not answer ${question}`,
    question,
  )
    .replaceAll("\r", "")
    .trim();
}

const runs = () => shell("docker compose ps -q --status running api").said.trim() !== "";

const LATER = "written before the backup, written after it";
const EARLIER = "written before the backup";
/**
 * The databases that are or were the board, each with what it holds by the test's own table,
 * and nothing where it is no console's database or not a whole one.
 */
function boards() {
  const said = must(
    `docker exec -i "$RIG_BOX" bash`,
    "the database does not say which boards it has",
    `for one in $(psql -X -At -U console -d postgres -c "select datname from pg_database where starts_with(datname, 'console') order by datname"); do
       echo "$one=$(psql -X -At -U console -d "$one" -c "select string_agg(note, ', ' order by at) from rig.notes where (select count(*) from drizzle.__drizzle_migrations) > 0" 2>/dev/null)"
     done`,
  );
  const lines = said.replaceAll("\r", "").trim().split("\n");
  return new Map(lines.map((line) => [line.split("=")[0], line.slice(line.indexOf("=") + 1)]));
}

/**
 * Holds the databases to what a restore may leave at any moment, one board live and none lost,
 * and answers which one is live, the one of before or the restored one, and the names there are.
 */
function standing(when) {
  const all = boards();
  const names = [...all.keys()].join(", ");
  expect(all.has("console"), `${when}: no board is live, of ${names}`);
  const live = all.get("console");
  if (live === LATER) {
    return { live: "before", names };
  }
  expect(live === EARLIER, `${when}: the board that is live holds "${live}"`);
  const kept = [...all].filter(([name]) => name.startsWith("console_before_"));
  expect(
    kept.length === 1 && kept[0][1] === LATER,
    `${when}: what was live is not kept once and whole: ${names}`,
  );
  return { live: "restored", names };
}

function stands(expected, when, names) {
  const found = standing(when);
  expect(found.live === expected, `${when}: the board that is live is not the ${expected} one`);
  expect(names === undefined || names.test(found.names), `${when}: there are ${found.names}`);
}

function refused(ran, words, what) {
  expect(ran.status === 1, `${what} was not refused (${ran.status}):\n${ran.said}`);
  expect(words.test(ran.said), `${what} was refused without the words ${words}:\n${ran.said}`);
}

/** The restored boards that were given up, which nothing asks for any more. */
function removeUndone() {
  for (const name of boards().keys()) {
    if (name.startsWith("console_restored_")) {
      must(`docker exec -i "$RIG_BOX" dropdb -U console ${name}`, `${name} was not removed`);
    }
  }
}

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

/** What a page says from a mark in it on, and nothing where the mark is not there. */
function pageFrom(page, mark) {
  const guide = readFileSync(join(here, page), "utf8").replaceAll("\r\n", "\n");
  const at = guide.indexOf(mark);
  return at < 0 ? "" : guide.slice(at);
}

/** The first commands of a page after a mark in it, as whoever keeps a console reads them. */
function commandsOf(page, mark, language = "sh") {
  const commands = new RegExp(`\\n *\`\`\`${language}\\n([\\s\\S]*?)\\n *\`\`\`\\n`, "u").exec(
    pageFrom(page, mark),
  )?.[1];
  expect(commands !== undefined, `${page} names no ${language} after "${mark.trim()}"`);
  return commands;
}

const FOLDER = '"$RIG/backup"';
const ONLY = /^console$/u;
const TWO = /^console, console_before_\d{8}_\d{6}$/u;

/** An installation with rows of the test's own, and a backup of it by the guide's commands. */
async function begin() {
  const port = await freePort();
  must(`./install.sh --image ${image} --port ${port}`, "the installation did not start");
  env.RIG_BOX = must("docker compose ps -q postgres", "there is no database").trim();
  // Rows whose names and values are awkward to count, some that are long, a table in parts, and
  // a schema that a plugin's role owns, which is restored only where that role is there.
  must(
    `docker exec -i "$RIG_BOX" psql -X -q -U console -d console -v ON_ERROR_STOP=1`,
    "the test's own rows were not written",
    `create schema rig;
     create table rig.notes (at int primary key, note text);
     insert into rig.notes values (1, '${EARLIER}');
     create table rig."it's a (table)" (body text);
     insert into rig."it's a (table)" values (E'COPY rig.notes (at) FROM stdin;\n\\.\n'), ('');
     create table rig.files (body bytea);
     insert into rig.files select decode(repeat('00ff5c2e0a', 200000), 'hex') from generate_series(1, 3);
     create table rig.parts (at int) partition by range (at);
     create table rig.first_part partition of rig.parts for values from (0) to (10);
     insert into rig.parts select generate_series(0, 9);
     create role rig_plugin login; create schema rig_plugin authorization rig_plugin;
     set role rig_plugin; create table rig_plugin.kept (value text); insert into rig_plugin.kept values ('a plugin''s');
     alter table rig_plugin.kept enable row level security, force row level security;
     create policy own on rig_plugin.kept to rig_plugin using (true);`,
  );
  must(commandsOf("upgrading.md", "\n## A backup\n"), "the guide's commands took no backup");
  must('mkdir "$RIG/backup" && mv console-backup* "$RIG/backup/"', "the backup did not move");
  ask("console", "insert into rig.notes values (2, 'written after it')");
  stands("before", "before any restore", ONLY);
}

/** What the script refuses, with the board live and the console running throughout. */
function refuses() {
  refused(restore("nowhere"), /there is no folder nowhere/u, "a folder that is not there");
  refused(restore("packs"), /console-backup\.dump is not there or is empty/u, "an empty folder");
  const whole = readFileSync(`${root}/backup/console-backup.dump`);
  // The table of contents is at the front and the rows after it: a file is spoiled in each.
  const spoiled = Buffer.from(whole);
  spoiled.fill(0, whole.length - 400, whole.length - 336);
  for (const [name, bytes] of [
    ["cut", whole.subarray(0, Math.floor(whole.length / 2))],
    ["short", whole.subarray(0, whole.length - 24)],
    ["spoiled", spoiled],
    ["other", Buffer.from("no backup\n")],
  ]) {
    mkdirSync(`${root}/${name}`);
    writeFileSync(`${root}/${name}/console-backup.dump`, bytes);
    copyFileSync(
      `${root}/backup/console-backup-roles.sql`,
      `${root}/${name}/console-backup-roles.sql`,
    );
    refused(restore(`"$RIG/${name}"`), /is not a whole backup/u, `a backup that is ${name}`);
  }
  refused(restore("--undo"), /nothing to undo/u, "an undo with nothing restored");
  // A database left by a restore made by hand: what is said of it is what makes way.
  must('docker exec -i "$RIG_BOX" createdb -U console console_before', "no database was made");
  const byHand = restore(FOLDER);
  refused(byHand, /ALTER DATABASE console_before RENAME TO/u, "a restore beside a console_before");
  const rename = /\((cd .* RENAME TO console_before_\d{8}_\d{6}')\)/u.exec(byHand.said)?.[1];
  must(rename, "the command that gives it a name with its moment does not run");
  const aside = [...boards().keys()].find((name) => /^console_before_\d/u.test(name));
  must(`docker exec -i "$RIG_BOX" dropdb -U console ${aside}`, `${aside} was not removed`);
  // Somebody signed in before the script begins, and somebody who comes as it restores.
  const leave = (name) =>
    ask(
      "postgres",
      `select pg_terminate_backend(pid) from pg_stat_activity where datname = 'console' and application_name = '${name}'`,
    );
  const guest = `docker exec -d "$RIG_BOX" psql -U console -d console -c "select pg_sleep(600)"`;
  must(guest, "nobody signed in");
  refused(
    restore(FOLDER),
    /somebody works in the database console[\s\S]*psql, as console/u,
    "a restore with a psql open",
  );
  expect(readFileSync(`${root}/changes`, "utf8") === "", "a refused restore changed something");
  leave("psql");
  refused(
    restore(FOLDER, { RIG_GUEST: "1" }),
    /somebody works in the database console/u,
    "a restore with a psql opened meanwhile",
  );
  leave("psql");
  stands("before", "after a restore that somebody was in the way of", ONLY);
  expect(runs(), "the console does not run after it");
  // Another console on this database signs in again when its sessions are ended.
  must(
    `docker exec -d -e PGAPPNAME=console-worker "$RIG_BOX" bash -c 'until [ -e /tmp/enough ]; do psql -U console -d console -c "select pg_sleep(600)"; done'`,
    "no other console signed in",
  );
  refused(
    restore(FOLDER),
    /another console works in this database[\s\S]*console-worker/u,
    "a restore under a console elsewhere",
  );
  must('docker exec -i "$RIG_BOX" touch /tmp/enough', "the other console did not end");
  leave("console-worker");
  refused(restore(FOLDER, { RIG_FAILS: "pg_restore -U" }), /was not restored/u, "one that failed");
  // A console that an operator's own compose file has open another database: nothing is restored
  // beside it and said to be live, and of the settings the names alone are said.
  const secret = "x".repeat(24);
  const other = (at) => `postgres://console:${secret}@${at}`;
  for (const [at, opens] of [
    ["postgres:5432/board", /started with board on the host postgres and console on/u],
    ["db.internal/console?sslmode=require", /started with console on the host db\.internal and/u],
  ]) {
    writeFileSync(
      `${folder}/compose.override.yaml`,
      `services:\n  api:\n    environment:\n      DATABASE_URL: ${other(at)}\n`,
    );
    for (const argv of [FOLDER, "--undo"]) {
      const ran = restore(argv);
      refused(ran, opens, `${argv} where the console opens ${at}`);
      expect(!ran.said.includes(secret), "it says a password of the settings");
      expect(readFileSync(`${root}/changes`, "utf8") === "", `${argv} changed something`);
    }
    rmSync(`${folder}/compose.override.yaml`);
  }
  // A program of the operator's own beside the console opens what it likes.
  writeFileSync(
    `${folder}/compose.override.yaml`,
    `services:\n  theirs:\n    image: ${image}\n    environment:\n      DATABASE_URL: ${other("db.internal/theirs")}\n`,
  );
  refused(restore("--undo"), /nothing to undo/u, "an undo beside a program of the operator's own");
  rmSync(`${folder}/compose.override.yaml`);
  stands("before", "after what is refused", ONLY);
  expect(runs(), "the console does not run after what is refused");
}

/** What a page's command says in a shell of the database's own, where the server is this one. */
const inBox = (command) => `docker exec -i "$RIG_BOX" ${command.trim()}`;

/**
 * A workspace's copy becomes the board of an installation that never knew the workspace's role,
 * nor the one its plugin works by; and an installation's backup is restored as a plain role.
 */
function copy() {
  plainCopy();
  const step = "**Copy its database**";
  const first = "Where the second step said statements to run before the copy";
  const freeing = commandsOf("moving.md", first);
  const taking = commandsOf("moving.md", "Then the command it says, in a shell");
  const name = /--dbname=(cw_[0-9a-f]{16}) /u.exec(taking)?.[1];
  expect(name !== undefined, `moving.md copies no workspace's database: ${taking}`);
  // The board as it was at the backup, in a database that is the workspace's own role's, which is
  // the control database's role's to give, as where the deployment made it.
  must(
    `docker exec -i "$RIG_BOX" bash -o pipefail`,
    "no workspace was made",
    `psql -X -q -U console -d postgres -v ON_ERROR_STOP=1 -c "create role ${name} superuser" -c "create database ${name} owner ${name} template template0" &&
     pg_dump -U console -d console --exclude-schema=rig_plugin --format=custom | pg_restore -U console -d ${name} --role=${name} --no-owner --no-privileges --exit-on-error &&
     psql -X -q -U console -d ${name} -v ON_ERROR_STOP=1 -c "delete from rig.notes where at = 2"`,
  );
  ask(
    "postgres",
    `alter role ${name} nosuperuser; create role console_control createrole; grant ${name} to console_control with admin true, inherit false, set false;
     create role ${name}_p_notes; grant ${name}_p_notes to ${name} with inherit true, set false`,
  );
  // A plugin's rows, which its policy names it for, and which their owner reads by that alone.
  ask(
    name,
    `create schema plugin_notes authorization ${name}_p_notes; set role ${name}_p_notes;
     create table plugin_notes.pages (value text); insert into plugin_notes.pages values ('a page');
     alter table plugin_notes.pages enable row level security, force row level security;
     create policy own on plugin_notes.pages to ${name}_p_notes using (true)`,
  );
  // As the page has it: a role made for the copy, the copy, and the role dropped again.
  ask("postgres", commandsOf("moving.md", step, "sql"));
  const early = shell(inBox(taking));
  expect(
    early.status !== 0 && /row-level security policy for table "pages"/u.test(early.said),
    `a copy is made of what a plugin keeps under row security as it is:\n${early.said}`,
  );
  must(inBox(freeing), "the guide's statements before a copy do not run");
  must(inBox(taking), "the guide's command took no copy of a workspace");
  const dropping = /`(DROP ROLE [a-z_]+;)`/u.exec(pageFrom("moving.md", step))?.[1];
  expect(dropping !== undefined, "moving.md does not say how the copy's role is dropped");
  ask("postgres", dropping);
  must(
    `docker exec -i "$RIG_BOX" psql -X -q -U console -d postgres -v ON_ERROR_STOP=1 -c "drop database ${name}" -c "drop role ${name}_p_notes, ${name}, console_control"`,
    "the workspace was not removed",
  );
  refused(
    restore("--copy nowhere.dump"),
    /nowhere\.dump is not there/u,
    "a copy that is not there",
  );
  const said = commandsOf("moving.md", "**Restore the copy**").trim();
  const argv = /^\.\/restore\.sh (.*)$/u.exec(said)?.[1];
  expect(argv !== undefined, `moving.md restores a copy with other than the script: ${said}`);
  restores(argv, "the restore of a workspace's copy");
  stands("restored", "after the restore of a workspace's copy", TWO);
  expect(!runs(), "the console was started before it was given the workspace's secret");
  expect(
    ask(
      "console",
      "select string_agg(distinct pg_get_userbyid(relowner), ',') from pg_class where relnamespace in ('public'::regnamespace, 'rig'::regnamespace)",
    ) === "console",
    "what was the workspace's role's is not the console's",
  );
  must(
    commandsOf("moving.md", "Where statements for what is restored came along").trim(),
    "the guide's statement on what is restored does not run",
  );
  expect(
    ask(
      "console",
      "select value || ' ' || relrowsecurity || relforcerowsecurity || polroles::text from plugin_notes.pages, pg_class join pg_policy on polrelid = pg_class.oid where pg_class.oid = 'plugin_notes.pages'::regclass",
    ) === "a page truetrue{0}",
    "what a plugin kept is not under its row security again",
  );
  restores("--undo", "the undo of a workspace's copy");
  stands("before", "after the undo of a workspace's copy");
  removeUndone();
}

/**
 * The backup of an installation, restored as the plain role a deployment that takes the console
 * in asks for, at a server that has no role of its plugin's.
 */
function plainCopy() {
  const step = "### A copy under a plain role";
  const making = commandsOf("moving.md", step, "sql");
  const role = /CREATE ROLE ([a-z_]+) LOGIN/u.exec(making)?.[1];
  expect(role !== undefined, `moving.md makes no role for the copy: ${making}`);
  const restoring = commandsOf("moving.md", "Then, as `acme_before` itself")
    .replace("@<server>/", "@127.0.0.1/")
    .replace("console-backup-acme.dump", '"$RIG/backup/console-backup.dump"');
  const roles = must(
    commandsOf("moving.md", "The console's own database says which roles"),
    "the guide's question for the roles that policies name was not answered",
  ).trim();
  expect(roles === "CREATE ROLE rig_plugin NOLOGIN;", `the roles that policies name: ${roles}`);
  // As at a server that never had the plugin's role.
  ask("postgres", "alter role rig_plugin rename to rig_elsewhere");
  // The databases are made one statement at a time: none is made in a transaction.
  ask("postgres", making);
  const early = shell(inBox(restoring));
  expect(
    early.status !== 0 && /role "rig_plugin" does not exist/u.test(early.said),
    `a backup whose policies name a role is restored without it:\n${early.said}`,
  );
  ask("postgres", `drop database ${role}; create database ${role} owner ${role}`);
  ask("postgres", roles);
  must(inBox(restoring), "the guide's command restored no backup as a plain role");
  expect(
    ask(
      role,
      "select pg_get_userbyid(relowner) || ' ' || relforcerowsecurity || ' ' || polroles[1]::regrole from pg_class join pg_policy on polrelid = pg_class.oid where pg_class.oid = 'rig_plugin.kept'::regclass",
    ) === `${role} true rig_plugin`,
    "a plugin's table is not the plain role's, with its policy",
  );
  ask(
    "postgres",
    `drop database ${role}; drop role ${role}; drop role rig_plugin; alter role rig_elsewhere rename to rig_plugin`,
  );
}

/** Ended by a signal after each step that changes something: nothing was changed, or all of it. */
function signals() {
  let after = 0;
  for (; ; after += 1) {
    const ran = restore(`${FOLDER} --no-start`, { RIG_SIGNAL: "TERM", RIG_AFTER: String(after) });
    const when = `a restore ended by a signal after ${after} steps`;
    if (!existsSync(`${root}/stopped`)) {
      expect(ran.status === 0, `a restore nobody stopped ended with ${ran.status}:\n${ran.said}`);
      break;
    }
    const { live, names } = standing(when);
    if (live === "before") {
      // Before its first step the script may be ended as any program is, with nothing to undo.
      expect(
        after === 0 ? ran.status !== 0 : ran.status === 143,
        `${when} ended with ${ran.status}:\n${ran.said}`,
      );
      expect(ONLY.test(names), `${when} left ${names}`);
      expect(runs(), `the console does not run after ${when}:\n${ran.said}`);
    } else {
      restores("--undo", "the undo");
      removeUndone();
    }
  }
  expect(after >= 7, `only ${after} steps change something, by the rig's count`);
  stands("restored", "after a restore nobody stopped", TWO);
  restores("--undo", "the undo");
  removeUndone();
}

/** Killed after each of them, by what no script can answer, and run again. */
function kills() {
  for (let after = 0; ; after += 1) {
    const when = `a restore killed after ${after} steps`;
    restore(`${FOLDER} --no-start`, { RIG_SIGNAL: "KILL", RIG_AFTER: String(after) });
    if (!existsSync(`${root}/stopped`)) {
      expect(after >= 6, `only ${after} steps change something, by the rig's count`);
      break;
    }
    standing(when);
    const again = restores(`${FOLDER} --no-start`, `${when} and run again`);
    expect(
      /--undo/u.test(again) && /dropdb -U console console_before_/u.test(again),
      `${when} and run again does not say what is kept:\n${again}`,
    );
    stands("restored", `${when} and run again`, TWO);
    restores("--undo --no-start", "the undo");
    stands("before", "after the undo");
    removeUndone();
  }
  restores("--undo --no-start", "the undo");
  stands("before", "after the undo");
  removeUndone();
}

/** An undo killed after each of its steps, the start of the console among them, and run again. */
function undoKilled() {
  restores(`${FOLDER} --no-start`, "the restore");
  for (let after = 0; ; after += 1) {
    const when = `an undo killed after ${after} steps`;
    const ran = restore("--undo", { RIG_SIGNAL: "KILL", RIG_AFTER: String(after) });
    if (!existsSync(`${root}/stopped`)) {
      expect(after >= 2, `an undo is never stopped after its change of names:\n${ran.said}`);
      expect(
        ran.status === 0 && /is undone already/u.test(ran.said),
        `an undo that was made and is run again ended with ${ran.status}:\n${ran.said}`,
      );
      break;
    }
    standing(when);
  }
  stands("before", "after the undo that was killed");
  removeUndone();
}

/** A restore, its undo, a board that lost its name, and the end of the board of before. */
function undo() {
  undoKilled();
  const said = restores(FOLDER, "the restore");
  const undoing = /^ {2}(.* --undo \d{8}_\d{6})$/mu.exec(said)?.[1];
  expect(undoing !== undefined, `it prints no command that undoes this restore:\n${said}`);
  stands("restored", "after the restore", TWO);
  expect(/is running at/u.test(said) && runs(), `the restored board was not started:\n${said}`);
  expect(
    ask(
      "console",
      "select value || ' of ' || (select tableowner from pg_tables where tablename = 'kept') from rig_plugin.kept",
    ) === "a plugin's of rig_plugin",
    "a plugin's table is not its role's, with its row",
  );
  const twice = restores(FOLDER, "the same restore once more");
  expect(/not restored a second time/u.test(twice), `it was restored again:\n${twice}`);
  stands("restored", "after the same restore once more", TWO);
  restores(`${FOLDER} --again --no-start`, "the same restore, asked for again");
  expect(boards().size === 3, "--again restored nothing");
  restores("--undo --no-start", "the undo of the second");
  stands("restored", "after the undo of the second");
  const undone = must(undoing, "the undo of the first, by the command that restore printed");
  expect(
    /is running at/u.test(undone) && runs(),
    `the board of before was not started:\n${undone}`,
  );
  stands("before", "after the undo");
  removeUndone();
  // As a restore made by hand may leave it: no database has the name the console opens.
  must("docker compose stop api", "the console did not stop");
  ask("postgres", "alter database console rename to console_before");
  refused(restore(FOLDER), /--undo/u, "a restore where no board is live");
  restores("--undo --no-start", "the undo where no board is live");
  stands("before", "after the undo where no board was live", ONLY);
  const named = restores("--undo --no-start", "that undo once more");
  expect(/is live again already/u.test(named), `it does not say that it was made:\n${named}`);
  stands("before", "after that undo once more", ONLY);
  // The room is given back by the command the script prints, once the restored board is kept.
  const last = restores(`${FOLDER} --no-start`, "the last restore");
  const printed = /\((cd .* dropdb -U console console_before_\d{8}_\d{6})\)/u.exec(last)?.[1];
  expect(printed !== undefined, `it prints no command that gives the room back:\n${last}`);
  must(printed, "the command it prints does not run");
  refused(restore("--undo"), /would leave no board/u, "an undo with nothing to go back to");
  const left = boards();
  expect(
    left.size === 1 && left.get("console") === EARLIER,
    `the restored board does not stand alone: ${[...left.keys()].join(", ")}`,
  );
}

/** The moment of a restore, by which the script names what was live until then. */
function momentIn(said) {
  const moment = /is kept whole, as console_before_(\d{8}_\d{6})\./u.exec(said)?.[1];
  expect(moment !== undefined, `it does not say what was live until then:\n${said}`);
  return moment;
}

/**
 * An undo over a board that was itself restored, stopped after each of its steps, the start of
 * the console among them, by what no script can answer and by a signal it can, and run again: it
 * goes on to its end, says so, and never undoes the earlier restore too, which takes its moment.
 */
function once() {
  const FIRST = `${EARLIER}, written on the first restored board`;
  const first = momentIn(restores(`${FOLDER} --no-start`, "the first restore"));
  ask("console", "insert into rig.notes values (3, 'written on the first restored board')");
  // What a board says of itself stays with it under every name.
  const saidOf = (name) =>
    ask(
      "postgres",
      `select shobj_description(oid, 'pg_database') from pg_database where datname = '${name}'`,
    );
  const mark = saidOf("console");
  const holds = (when, live) => {
    const all = boards();
    expect(
      live.includes(all.get("console")),
      `${when}: the live board holds "${all.get("console")}"`,
    );
    expect(
      all.get(`console_before_${first}`) === LATER,
      `${when}: the board of before the first restore is not where it was: ${[...all.keys()].join(", ")}`,
    );
  };
  for (const signal of ["TERM", "KILL"]) {
    for (let after = 0; ; after += 1) {
      const when = `an undo ended by ${signal} after ${after} steps`;
      const second = momentIn(restores(`${FOLDER} --again --no-start`, "the second restore"));
      holds("after the second restore", [EARLIER]);
      const ran = restore("--undo", { RIG_SIGNAL: signal, RIG_AFTER: String(after) });
      const wasStopped = existsSync(`${root}/stopped`);
      holds(when, wasStopped ? [EARLIER, FIRST] : [FIRST]);
      // What it says to do next is done: once more, over an undo that was made or was not.
      const again = restores("--undo", `${when} and run again`);
      holds(`${when} and run again`, [FIRST]);
      expect(runs(), `the console does not run after ${when} and run again:\n${again}`);
      expect(
        saidOf("console") === `${mark}, brought back from console_before_${second}`,
        `${when}: the live board says of itself "${saidOf("console")}"`,
      );
      if (!wasStopped) {
        const by = restores(`--undo ${second}`, "that undo, asked for by its moment");
        expect(/is undone already/u.test(by), `it is not known by its moment:\n${by}`);
        expect(
          by.includes(`--undo ${first}`),
          `it does not say how the first restore is undone:\n${by}`,
        );
        holds("after that undo, asked for by its moment", [FIRST]);
      }
      removeUndone();
      if (!wasStopped) {
        expect(ran.status === 0, `an undo nobody stopped ended with ${ran.status}:\n${ran.said}`);
        expect(after >= 3, `only ${after} steps of an undo change something, by the rig's count`);
        break;
      }
    }
  }
  refused(restore("--undo 20200101_000000"), /is none of a restore of/u, "an undo of no restore");
  // Stopped behind the change of names, a restore told --again says to leave that out.
  const names = { RIG_SIGNAL: "TERM", RIG_AFTER: "6" };
  const ran = restore(`${FOLDER} --again --no-start`, names);
  expect(
    boards().get("console") === FIRST || /Run it again, without --again/u.test(ran.said),
    `a restore told --again says to run it so again:\n${ran.said}`,
  );
  if (boards().get("console") !== FIRST) {
    restores("--undo --no-start", "the undo of the last");
    removeUndone();
  }
  // The first restore is undone by its moment, and that too is known when it is asked for again.
  for (const time of ["", " once more"]) {
    restores(`--undo ${first}`, `the undo of the first restore${time}`);
    stands("before", `after the undo of the first restore${time}`);
  }
  removeUndone();
}

/** `--no-start` over a board that was restored already and started: it is stopped, and is the backup's. */
function rests() {
  // The database dies as the names are to be changed: how it stands is not known then, but that the
  // console was stopped is, and the script says it.
  const died = restore(FOLDER, { RIG_FAILS: "begin; alter database|select exists" });
  refused(died, /does not answer[\s\S]*The console is stopped/u, "a restore under a dead database");
  expect(!runs(), "the console runs after a restore under a dead database");
  stands("before", "after a restore under a dead database");
  restores(FOLDER, "the restore");
  expect(runs(), "the restored board was not started");
  // A stop that fails, and one that says it was done and was not.
  for (const how of ["RIG_FAILS", "RIG_SKIPS"]) {
    const ran = restore(`${FOLDER} --no-start`, { [how]: "compose stop" });
    refused(ran, /could not be stopped/u, `a restore whose stop of the console ${how}`);
    expect(!/is stopped, as asked/u.test(ran.said), `it says it is stopped:\n${ran.said}`);
    expect(runs(), "the rig stopped the console");
  }
  const said = restores(`${FOLDER} --no-start`, "the same restore, left stopped");
  expect(/not restored a second time/u.test(said), `it was restored again:\n${said}`);
  expect(!runs(), `it says it is stopped, and the console runs:\n${said}`);
  stands("restored", "after the same restore, left stopped", TWO);
  // A later release has moved the board since: that is not the board the backup's release knows.
  must("./install.sh", "the console did not start");
  const migrations = "select count(*) from drizzle.__drizzle_migrations";
  const held = ask("console", migrations);
  ask("console", "insert into drizzle.__drizzle_migrations (hash, created_at) values ('later', 1)");
  ask("console", "insert into rig.notes values (4, 'written under the later release')");
  const moved = restores(`${FOLDER} --no-start`, "the restore over a board that was moved since");
  expect(/restored once more/u.test(moved), `it does not say that it was moved:\n${moved}`);
  expect(!runs(), `the console runs on the board of the backup:\n${moved}`);
  expect(
    ask("console", migrations) === held && boards().get("console") === EARLIER,
    `the board that is live is not the backup's:\n${moved}`,
  );
  const kept = boards().get(`console_before_${momentIn(moved)}`);
  expect(
    kept === `${EARLIER}, written under the later release`,
    `the board that was moved is not kept whole: "${kept}"`,
  );
  const first = /--undo (\d{8}_\d{6})/u.exec(
    restores("--undo --no-start", "its undo") &&
      restores("--undo --no-start", "its undo once more"),
  )?.[1];
  expect(first !== undefined, "it does not say how the first restore is undone");
  restores(`--undo ${first}`, "the undo of the first restore");
  stands("before", "after both undos");
  removeUndone();
}

/**
 * A second run while the first is at work, held where it is about to stop the console and no
 * session of its own is in the databases: the second says so and changes nothing, whatever it was
 * asked for, and the first goes on to its end.
 */
function two() {
  must(
    `(RIG_HOLDS="compose stop" bash "$RIG/its deploy/restore.sh" ${FOLDER} --no-start >"$RIG/first.log" 2>&1; echo $? >"$RIG/first.done") >/dev/null 2>&1 &`,
    "the first did not begin",
  );
  const waits = (name) =>
    must(
      `for time in $(seq 1 540); do [ ! -e "$RIG/${name}" ] || exit 0; sleep 1; done; cat "$RIG/first.log"; exit 1`,
      `the first did not come to be ${name}`,
    );
  waits("held");
  const names = () => [...boards().keys()].join(", ");
  const before = names();
  expect(before === "console, console_restoring", `beside the first there are ${before}`);
  for (const argv of [FOLDER, "--undo"]) {
    refused(
      restore(argv),
      /another run of this script is at work here \(.*, since .* UTC\), and nothing was changed/u,
      `${argv} beside a restore`,
    );
    expect(readFileSync(`${root}/changes`, "utf8") === "", `${argv} changed something`);
    expect(names() === before && runs(), `${argv} beside a restore left ${names()}`);
  }
  must('touch "$RIG/go"', "the first was not let go on");
  waits("first.done");
  expect(
    readFileSync(`${root}/first.done`, "utf8").trim() === "0",
    `the first failed:\n${readFileSync(`${root}/first.log`, "utf8")}`,
  );
  stands("restored", "after the first", TWO);
  restores("--undo --no-start", "its undo");
  stands("before", "after its undo");
  removeUndone();
}

process.on("exit", () => {
  shell("docker compose down --volumes --remove-orphans --timeout 5");
  rmSync(root, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(130));
}
let part = "the installation";
try {
  const parts = Object.keys(PARTS).filter((name) => named.length === 0 || named.includes(name));
  say(`an installation of ${image}, and a backup of it by the guide's commands`);
  await begin();
  for (const [at, name] of parts.entries()) {
    // Each part begins with the board of before, and its console running.
    if (at > 0 && !runs()) must("./install.sh", "the console did not start");
    say(name);
    part = name;
    stands("before", `before the part ${name}`, ONLY);
    PARTS[name]();
  }
  say(`passed: a restore on ${image}`);
} catch (error) {
  process.exitCode = 1;
  const why = error instanceof Failure ? error.message : (error.stack ?? String(error));
  process.stderr.write(`test-restore: failed: ${why}\n`);
  // The log of a CI job is read by whoever is signed in there, and an annotation by everybody.
  if (env.GITHUB_ACTIONS === "true") {
    const line = why
      .slice(0, 3000)
      .replaceAll("%", "%25")
      .replaceAll("\r", "")
      .replaceAll("\n", "%0A");
    say(`::error title=test-restore: ${part}::${line}`);
  }
}
