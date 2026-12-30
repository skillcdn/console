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
  appendFileSync,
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
// stops the script once so many were made, does as if one of them had failed, each time or once, or
// as if it had been done, or loses the answer of one that was done, waits at one until it is let go on, or loses a row of what is restored, or has somebody at
// work in the database's container as the backup is being restored. And it strikes the script in
// the middle of a call, as Ctrl-C does, with all that is of its group: the `docker` here ends, and
// what it began in the container goes on, held up there by whoever holds the names of the databases,
// or begins only afterwards. Whoever strikes on goes on through every call of the way out, and is
// told of each whether the run still holds its lock.
const DOCKER = `#!/usr/bin/env bash
# Whether this call of a kind is the one that is meant: the first of them, unless it says which.
meant() {
  echo >>"$RIG/met"
  [ "$(wc -l <"$RIG/met")" -ge "\${RIG_WHICH:-1}" ]
}
case "$*" in
  *" dropdb "* | *" -v beside="* | *"pg_restore -U"* | *VERBOSITY=verbose* | *"where datname = 'console' and starts_with"* | *"alter database"* | "compose --profile "*" stop "* | "compose up "*) changes=true ;;
  *) changes=false ;;
esac
if [ -n "\${RIG_AFTER:-}" ] && [ ! -e "$RIG/stopped" ]; then
  if [ "$(wc -l <"$RIG/changes")" -ge "$RIG_AFTER" ]; then
    : >"$RIG/stopped"
    kill "-$RIG_SIGNAL" "$(cat "$RIG/script")"
    [ "$RIG_SIGNAL" = KILL ] || exit 0
    exit 1
  fi
fi
! $changes || echo "\${*//$'\\n'/ }" >>"$RIG/changes"
# Whoever holds the names of the databases lets go once the script has looked at them.
if [ -n "\${RIG_LETS_GO:-}" ] && [[ "$*" == *" dropdb "* ]]; then
  "$RIG_DOCKER" exec "$RIG_BOX" psql -X -q -At -U console -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where query like 'begin; lock table%'" </dev/null >/dev/null
fi
if [ -n "\${RIG_STRIKES_ON:-}" ] && [ -e "$RIG/stopped" ]; then
  trap '' INT
  "$RIG_DOCKER" "$@" <&0 &
  while kill -0 $! 2>/dev/null; do
    kill -INT -- "-$(cat "$RIG/script")"
    sleep 0.05
  done
  "$RIG_DOCKER" exec "$RIG_BOX" psql -X -At -U console -d postgres -c "select count(*) from pg_locks where locktype = 'advisory'" </dev/null >>"$RIG/locks"
  wait $!
  exit
fi
if [ -n "\${RIG_STRIKES:-}" ] && [ ! -e "$RIG/stopped" ] && [[ "$*" =~ $RIG_STRIKES ]] && meant; then
  : >"$RIG/stopped"
  trap '' INT
  if [ -n "\${RIG_LATE:-}" ]; then
    (until [ -e "$RIG/go" ]; do sleep 0.2; done; "$RIG_DOCKER" "$@"; : >"$RIG/late") >/dev/null 2>&1 8>&- 9>&- &
  else
    "$RIG_DOCKER" exec -d "$RIG_BOX" psql -U console -d postgres -c "begin; lock table pg_database in share mode; select pg_sleep(\${RIG_HOLDS_NAMES:-6})"
    sleep 1
    "$RIG_DOCKER" "$@" <&0 >/dev/null &
    sleep 1
    kill -KILL $!
  fi
  if [ -n "\${RIG_SIGNAL:-}" ]; then kill "-$RIG_SIGNAL" "$(cat "$RIG/script")"; else kill -INT -- "-$(cat "$RIG/script")"; fi
  exit 130
fi
if [ -n "\${RIG_FAILS:-}" ] && [[ "$*" =~ $RIG_FAILS ]]; then
  echo "the rig fails this one" >&2
  exit 1
fi
if [ -n "\${RIG_FAILS_ONCE:-}" ] && [ ! -e "$RIG/failed" ] && [[ "$*" =~ $RIG_FAILS_ONCE ]] && meant; then
  : >"$RIG/failed"
  echo "the rig fails this one once" >&2
  exit 1
fi
if [ -n "\${RIG_MUTES:-}" ] && [[ "$*" =~ $RIG_MUTES ]]; then
  "$RIG_DOCKER" "$@"
  echo "the rig loses the answer of this one" >&2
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
    [ -z "\${RIG_MEANWHILE:-}" ] || "$RIG_DOCKER" exec -d "$RIG_BOX" bash -c "$RIG_MEANWHILE"
    if [ -n "\${RIG_LOSES:-}" ]; then
      "$RIG_DOCKER" "$@" && exec "$RIG_DOCKER" exec "$RIG_BOX" psql -q -U console -d console_restoring -c "$RIG_LOSES"
      exit 1
    fi
    ;;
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

/** Runs restore.sh as a terminal does, in a group of its own, and writes down which, so that the rig can stop it. */
function restore(argv, more = {}) {
  rmSync(`${root}/stopped`, { force: true });
  rmSync(`${root}/failed`, { force: true });
  rmSync(`${root}/met`, { force: true });
  writeFileSync(`${root}/changes`, "");
  const line = `set -m; bash -c 'echo $$ >"$RIG/script"; exec bash "$RIG/its deploy/restore.sh" ${argv}' & set +m; wait $!`;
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

const runs = (service = "api") =>
  shell(`docker compose --profile runner ps -q --status running ${service}`).said.trim() !== "";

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

/** What the script says last of the board that was live, wherever it ends before the names are changed. */
const UNTOUCHED =
  /^restore: (nothing was changed: )?the board that was live is (live, )?as it was$/mu;

/** And what a run says that is not the one at work here, or ended before it was: of the board it knows nothing. */
const NOTHING = /^restore: this run changed nothing$/mu;
/** And where no database has the name the console opens, before the run and after it. */
const NAMELESS =
  /^restore: no database here has the name the console opens, console, as before this run: .* --undo /mu;

function refused(ran, words, what, last = UNTOUCHED) {
  expect(ran.status === 1, `${what} was not refused (${ran.status}):\n${ran.said}`);
  expect(words.test(ran.said), `${what} was refused without the words ${words}:\n${ran.said}`);
  expect(last.test(ran.said), `${what} does not say how the board stands, ${last}:\n${ran.said}`);
}

/** The same, before anything was made or changed. */
function refusedAtOnce(ran, words, what, last) {
  refused(ran, words, what, last);
  expect(readFileSync(`${root}/changes`, "utf8") === "", `${what} changed something`);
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
  const [, indent, commands] =
    new RegExp(`\\n( *)\`\`\`${language}\\n([\\s\\S]*?)\\n *\`\`\`\\n`, "u").exec(
      pageFrom(page, mark),
    ) ?? [];
  expect(commands !== undefined, `${page} names no ${language} after "${mark.trim()}"`);
  // Those of a step stand under it, and are read without that, as the page shows them.
  return commands.replace(new RegExp(`^${indent}`, "gmu"), "");
}

const FOLDER = '"$RIG/backup"';
const ONLY = /^console$/u;
const TWO = /^console, console_before_\d{8}_\d{6}$/u;

/** An installation with rows of the test's own, and a backup of it by the guide's commands. */
async function begin() {
  const port = await freePort();
  must(`./install.sh --image ${image} --port ${port} --no-start`, "no settings were written");
  // What the role `runner` asks for, which the parts that run it beside the api start.
  appendFileSync(
    `${folder}/.env`,
    `GITHUB_CLIENT_ID=invented\nGITHUB_CLIENT_SECRET=${"b".repeat(24)}\nPUBLIC_URL=http://127.0.0.1:${port}\nAUTH_SECRET=${"a".repeat(64)}\n`,
  );
  must("./install.sh", "the installation did not start");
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
  refused(restore("nowhere"), /there is no folder nowhere/u, "a folder that is not there", /^/u);
  refused(restore("packs"), /-backup\.dump is not there or is empty/u, "an empty folder", /^/u);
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
    refusedAtOnce(restore(`"$RIG/${name}"`), /is not a whole backup/u, `a backup that is ${name}`);
  }
  // Whole, and of something else: a database with no console in it, and one no release ever ran on.
  for (const [name, making, words] of [
    ["theirs", "create table board (at int)", /is not a backup of a console's database/u],
    [
      "bare",
      "create schema drizzle; create table drizzle.__drizzle_migrations (at int)",
      /holds no release's schema/u,
    ],
  ]) {
    mkdirSync(`${root}/${name}`);
    ask("postgres", `create database ${name}`);
    ask(name, making);
    must(
      `docker exec -i "$RIG_BOX" pg_dump -U console -d ${name} --format=custom >"$RIG/${name}/console-backup.dump" && cp "$RIG/backup/console-backup-roles.sql" "$RIG/${name}/"`,
      `no backup of ${name} was made`,
    );
    ask("postgres", `drop database ${name}`);
    refusedAtOnce(restore(`"$RIG/${name}"`), words, `a backup of ${name}`);
  }
  // A role the server refuses, which is not one that is there already.
  mkdirSync(`${root}/roles`);
  must(
    `cp "$RIG"/backup/* "$RIG/roles/" && echo 'CREATE ROLE pg_rig;' >>"$RIG/roles/console-backup-roles.sql"`,
    "no file of roles was made",
  );
  refused(
    restore('"$RIG/roles"'),
    /a role of .* was not made: .*pg_rig/u,
    "a backup with a role the server refuses",
  );
  room();
  refused(restore("--undo"), /nothing to undo/u, "an undo with nothing restored");
  // A database left by a restore made by hand: what is said of it is what makes way.
  must('docker exec -i "$RIG_BOX" createdb -U console console_before', "no database was made");
  const byHand = restore(FOLDER);
  refused(byHand, /ALTER DATABASE console_before RENAME TO/u, "a restore beside a console_before");
  const rename = /\((cd .* RENAME TO console_before_\d{8}_\d{6}')\)/u.exec(byHand.said)?.[1];
  must(rename, "the command that gives it a name with its moment does not run");
  const aside = [...boards().keys()].find((name) => /^console_before_\d/u.test(name));
  must(`docker exec -i "$RIG_BOX" dropdb -U console ${aside}`, `${aside} was not removed`);
  // Somebody works in the database that a restore is made in: another restore, begun by hand.
  must('docker exec -i "$RIG_BOX" createdb -U console console_restoring', "no database was made");
  must(
    'docker exec -d "$RIG_BOX" psql -U console -d console_restoring -c "select pg_sleep(600)"',
    "nobody signed in",
  );
  refusedAtOnce(
    restore(FOLDER),
    /another restore is at work here, in console_restoring:[\s\S]*psql, as console/u,
    "a restore beside one made by hand",
  );
  ask("postgres", "drop database console_restoring with (force)");
  // Somebody signed in before the script begins, and somebody who comes as it restores.
  const leave = (name) =>
    ask(
      "postgres",
      `select pg_terminate_backend(pid) from pg_stat_activity where datname = 'console' and application_name = '${name}'`,
    );
  const guest = `docker exec -d "$RIG_BOX" psql -U console -d console -c "select pg_sleep(600)"`;
  must(guest, "nobody signed in");
  refusedAtOnce(
    restore(FOLDER),
    /somebody works in the database console[\s\S]*psql, as console/u,
    "a restore with a psql open",
  );
  leave("psql");
  refused(
    restore(FOLDER, { RIG_MEANWHILE: 'psql -U console -d console -c "select pg_sleep(600)"' }),
    /somebody works in the database console/u,
    "a restore with a psql opened meanwhile",
  );
  leave("psql");
  stands("before", "after a restore that somebody was in the way of", ONLY);
  expect(runs(), "the console does not run after it");
  // Another console on this database, there before the script begins or come as it restores: that
  // one signs in again when its sessions are ended.
  const worker = `export PGAPPNAME=console-worker; until [ -e /tmp/enough ]; do psql -U console -d console -c "select pg_sleep(600)"; done`;
  must(`docker exec -d "$RIG_BOX" bash -c '${worker}'`, "no other console signed in");
  refusedAtOnce(
    restore(FOLDER),
    /another console works in this database[\s\S]*console-worker/u,
    "a restore under a console elsewhere",
  );
  const enough = () => {
    must('docker exec -i "$RIG_BOX" touch /tmp/enough', "the other console did not end");
    leave("console-worker");
  };
  enough();
  must('docker exec -i "$RIG_BOX" rm /tmp/enough', "it is not to begin again");
  refused(
    restore(FOLDER, { RIG_MEANWHILE: worker }),
    /another console works in this database[\s\S]*signed in again after it was ended here:[\s\S]*console-worker/u,
    "a restore under a console elsewhere that came meanwhile",
  );
  enough();
  expect(runs(), "the console does not run after it");
  // One that failed, whose docker then does not say whether the console runs: that is not said.
  const failed = restore(FOLDER, { RIG_FAILS: "pg_restore -U|ps -q --status running api" });
  refused(failed, /was not restored/u, "one that failed");
  expect(
    !/does not run/u.test(failed.said),
    `it says of the console what it cannot know:\n${failed.said}`,
  );
  refusedAtOnce(
    restore(FOLDER, { RIG_FAILS: "config --services" }),
    /does not say which services are started here/u,
    "a restore whose docker does not say what is started",
    NOTHING,
  );
  // A restore that lost a row on the way is held to the number the backup says, table by table.
  refused(
    restore(FOLDER, { RIG_LOSES: "delete from rig.parts where at = 3" }),
    /does not hold what the backup does, in: rig\.first_part\s/u,
    "a restore that lost a row",
  );
  // A console that an operator's own compose file has open another database: nothing is restored
  // beside it and said to be live, and of the settings the names alone are said.
  const secret = "x".repeat(24);
  const other = (at) => `postgres://console:${secret}@${at}`;
  for (const [service, at, opens] of [
    ["api", "postgres:5432/board", /started with board on the host postgres and console on/u],
    ["api", "db.internal/console?sslmode=require", /with console on the host db\.internal and/u],
    ["runner", "db.internal/board", /started with board on the host db\.internal and console on/u],
  ]) {
    writeFileSync(
      `${folder}/compose.override.yaml`,
      `services:\n  ${service}:\n    environment:\n      DATABASE_URL: ${other(at)}\n`,
    );
    for (const argv of [FOLDER, "--undo"]) {
      const ran = restore(argv, { COMPOSE_PROFILES: "runner" });
      refusedAtOnce(ran, opens, `${argv} where the ${service} opens ${at}`, NOTHING);
      expect(!ran.said.includes(secret), "it says a password of the settings");
    }
    // The role that is started by its profile alone is not asked where nothing asks for it.
    if (service === "runner") {
      refusedAtOnce(restore("--undo"), /nothing to undo/u, "an undo beside a runner nobody starts");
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

/**
 * A disk with too little room, as a `df` in the database's container says it: refused with both
 * numbers before anything is made; and begun all the same where it is asked for, ended before the
 * server is out of room.
 */
function room() {
  const says = (free, log) =>
    must(
      `docker exec -i "$RIG_BOX" bash -c 'cat >/usr/local/bin/df && chmod +x /usr/local/bin/df'`,
      "the disk says what it said",
      `#!/bin/sh\necho "Filesystem 1024-blocks Used Available Capacity Mounted on"\necho "/dev/one 900000000 1 ${free} 1% /one"\necho "/dev/${log === undefined ? "one" : "two"} 900000000 1 ${log ?? free} 1% ${log === undefined ? "/one" : "/two"}"\n`,
    );
  says(102400);
  refusedAtOnce(
    restore(FOLDER),
    /too little room for a second board: \d{3} MB are needed at \/one .*, and 100 MB are free/u,
    "a restore with too little room",
  );
  says(900000, 102400);
  refusedAtOnce(
    restore(FOLDER),
    /: \d{3} MB are needed at \/two .*, and 100 MB are free/u,
    "a restore with too little room for the server's log",
  );
  refused(
    restore(`${FOLDER} --no-room-check`),
    /less than 128 MB left .* ended before the server is out of room[\s\S]*was not restored; the lines above/u,
    "a restore told not to ask for the room",
  );
  stands("before", "after a restore that was ended for the room", ONLY);
  must('docker exec -i "$RIG_BOX" rm /usr/local/bin/df', "the disk is not itself again");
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
    /Nothing was changed$/mu,
  );
  // The live database as an operator may have made it, for a role that is no superuser, with what is
  // set on it and who may sign in: the one that takes its place has all of it.
  ask(
    "postgres",
    `create role rig_board login; alter database console owner to rig_board; alter database console connection limit 90;
     alter database console set lock_timeout = '7s'; alter role rig_plugin in database console set search_path = rig_plugin, "$user";
     revoke connect on database console from public; grant connect on database console to rig_plugin`,
  );
  const made = () =>
    ask(
      "postgres",
      `select pg_get_userbyid(datdba), datconnlimit, datcollate, datctype,
         (select string_agg(concat_ws(' ', grantee::regrole, privilege_type, is_grantable), ',' order by grantee, privilege_type) from aclexplode(datacl)),
         (select string_agg(setrole::regrole || ' ' || setconfig::text, ' ' order by setrole) from pg_db_role_setting where setdatabase = pg_database.oid)
       from pg_database where datname = 'console'`,
    );
  const asMade = made();
  expect(/^rig_board\|90\|.*lock_timeout=7s.*search_path=/u.test(asMade), `it is ${asMade}`);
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
    ) === "rig_board",
    "what was the workspace's role's is not the role's the live database was made for",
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
  expect(made() === asMade, `the restored database is made as ${made()}, not as ${asMade}`);
  // A console that signs in as that role could not work on the board of a backup taken where the
  // console signed in as another: said before the names are changed.
  writeFileSync(
    `${folder}/compose.override.yaml`,
    "services:\n  migrate:\n    environment:\n      DATABASE_URL: postgres://rig_board@postgres:5432/console\n",
  );
  refused(
    restore(`${FOLDER} --no-start`),
    /signs in as rig_board here, which may not change the board of this backup[\s\S]*--copy /u,
    "a backup whose board is another role's",
  );
  rmSync(`${folder}/compose.override.yaml`);
  stands("restored", "after a backup whose board is another role's", TWO);
  restores("--undo", "the undo of a workspace's copy");
  stands("before", "after the undo of a workspace's copy");
  removeUndone();
  ask(
    "postgres",
    "alter database console owner to console; alter database console connection limit -1; grant connect on database console to public; alter database console reset all; alter role rig_plugin in database console reset all",
  );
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

/**
 * Ended by a signal after each step that changes something: nothing was changed, or all of it. The
 * console runs its agent accounts itself here, by the `runner` of the compose file.
 */
function signals() {
  appendFileSync(`${folder}/.env`, "COMPOSE_PROFILES=runner\n");
  must("./install.sh", "the console did not start with its runner");
  expect(runs("runner"), "the runner does not run");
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
      expect(runs() && runs("runner"), `the console does not run after ${when}:\n${ran.said}`);
      expect(after === 0 || UNTOUCHED.test(ran.said), `${when} does not say so:\n${ran.said}`);
    } else {
      expect(/after the names were changed/u.test(ran.said), `${when} says:\n${ran.said}`);
      restores("--undo", "the undo");
      removeUndone();
    }
  }
  expect(after >= 7, `only ${after} steps change something, by the rig's count`);
  stands("restored", "after a restore nobody stopped", TWO);
  expect(!runs() && !runs("runner"), "the console runs after a restore that leaves it stopped");
  restores("--undo", "the undo");
  expect(runs("runner"), "the runner was not started after the undo");
  removeUndone();
  writeFileSync(
    `${folder}/.env`,
    readFileSync(`${folder}/.env`, "utf8").replace("COMPOSE_PROFILES=runner\n", ""),
  );
  must("docker compose --profile runner rm --stop --force runner", "the runner was not removed");
  strikes();
}

/**
 * Struck by Ctrl-C in the middle of a call: what the call began in the database's container goes
 * on, and the last word is true of the board all the same, then and later.
 */
function strikes() {
  const reading = restore(FOLDER, { RIG_STRIKES: "pg_restore --list", RIG_LATE: "1" });
  expect(
    reading.status === 130 && UNTOUCHED.test(reading.said),
    `a restore struck as it reads the backup ended with ${reading.status}:\n${reading.said}`,
  );
  const late = (what) => {
    must('rm -f "$RIG/late"; touch "$RIG/go"', "what was late was not let go on");
    must(
      'for time in $(seq 1 60); do [ ! -e "$RIG/late" ] || exit 0; sleep 1; done; exit 1',
      `${what} did not end`,
    );
    rmSync(`${root}/go`);
  };
  late("the reading");
  const strike = (argv, board, more = {}) => {
    const at = more.RIG_STRIKES ?? "the change of names";
    const when = `${argv} struck at ${at}${more.RIG_LATE ? ", which then begins" : ""}`;
    const ran = restore(argv, { RIG_STRIKES: "alter database", ...more });
    expect(
      ran.status === 130 && UNTOUCHED.test(ran.said),
      `${when} ended with ${ran.status}:\n${ran.said}`,
    );
    if (more.RIG_LATE) {
      late("the change of names");
    } else {
      must(
        `for time in $(seq 1 60); do [ "$(docker exec "$RIG_BOX" psql -X -At -U console -d postgres -c "select count(*) from pg_stat_activity where datname = 'postgres' and pid <> pg_backend_pid()")" != 0 ] || exit 0; sleep 0.5; done; exit 1`,
        "whoever held the names did not let go of them",
      );
    }
    stands(board, when);
    return ran;
  };
  strike(FOLDER, "before");
  expect(runs(), "the console does not run after it");
  // What was seen of the boards is kept where a later look is cut off or fails.
  const later = { RIG_WHICH: "2" };
  strike(FOLDER, "before", { ...later, RIG_STRIKES: "select 'moment '" });
  refusedAtOnce(
    restore(FOLDER, { ...later, RIG_FAILS_ONCE: "select 'moment '" }),
    /the database does not answer, and the line above says why/u,
    "a restore whose second look fails",
  );
  // As it stops the console, which takes the longest, and then through all of its way out.
  strike(FOLDER, "before", { RIG_STRIKES: " stop api migrate", RIG_STRIKES_ON: "1" });
  expect(runs(), "the console does not run after it was struck again and again");
  const locks = readFileSync(`${root}/locks`, "utf8").trim().split("\n");
  expect(
    locks.length >= 5 && locks.every((one) => one.trim() === "1"),
    `another run may begin beside its way out: ${locks.join(" ")}`,
  );
  strike(FOLDER, "before", { RIG_LATE: "1" });
  expect(ONLY.test([...boards().keys()].join(", ")), "what was made is left there");
  // Killed there, it leaves its change of names at work: the next run ends that before it looks.
  restore(FOLDER, {
    RIG_STRIKES: "alter database",
    RIG_SIGNAL: "KILL",
    RIG_HOLDS_NAMES: "120",
  });
  restores(`${FOLDER} --no-start`, "the restore after one killed as it changes the names", {
    RIG_LETS_GO: "1",
  });
  stands("restored", "after a restore killed as it changes the names, and run again", TWO);
  strike("--undo", "restored");
  strike("--undo", "restored", { RIG_LATE: "1" });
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
  // With a runner that was started by hand, for which nothing in the settings asks, and with somebody
  // who looks into every database there is, the one that is being restored among them.
  must("docker compose --profile runner up -d", "no runner was started by hand");
  // And with the health check of the database's container signed in as it begins, slow for once.
  must(
    'docker exec -d -e PGAPPNAME=pg_isready "$RIG_BOX" psql -U console -d console -c "select pg_sleep(5)"',
    "nobody signed in",
  );
  const watching = 'psql -U console -d console_restoring -c "select pg_sleep(600)"';
  // Struck as it starts the runner again, it names it, since install.sh does not start it.
  const struck = restore(FOLDER, {
    RIG_MEANWHILE: watching,
    RIG_STRIKES: " up -d --no-deps runner",
  });
  expect(
    struck.status === 130 && /after the names were changed: .* Run it again: /u.test(struck.said),
    `a restore struck as it starts the console ended with ${struck.status}:\n${struck.said}`,
  );
  const byItself = (ran) => {
    const line = /^ {2}runner was stopped too, .*: \((cd .* up -d runner)\)$/mu.exec(ran.said)?.[1];
    expect(line !== undefined, `it does not name the runner:\n${ran.said}`);
    must(line, "the command that starts the runner does not run");
    expect(runs("runner"), "the command that starts the runner does not start it");
  };
  byItself(struck);
  const said = restores(FOLDER, "the restore, run again");
  expect(/not restored a second time/u.test(said), `it was restored again:\n${said}`);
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
  // A console that does not start behind it: this folder is no bundle, which --offline asks for.
  const second = restore(`${FOLDER} --again --offline`);
  const NOT_STARTED = /^restore: .* is live.*, and the console did not start on it;/mu;
  refused(second, /made from a bundle/u, "a restore that starts without internet", NOT_STARTED);
  const back = /Or put back the board that was live before: .* --undo (\d{8}_\d{6})$/mu.exec(
    second.said,
  )?.[1];
  expect(boards().size === 3 && back !== undefined, `it says:\n${second.said}`);
  byItself(second);
  // Nobody is sent out of the board that an undo brings back.
  must(
    `docker exec -d "$RIG_BOX" psql -U console -d console_before_${back} -c "select pg_sleep(600)"`,
    "nobody signed in",
  );
  refusedAtOnce(
    restore("--undo"),
    /somebody works in the database console_before_\d{8}_\d{6}, /u,
    "an undo with a psql open in the board of before",
  );
  ask(
    "postgres",
    `select pg_terminate_backend(pid) from pg_stat_activity where datname = 'console_before_${back}'`,
  );
  const third = restore("--undo --offline");
  refused(third, /made from a bundle/u, "an undo that starts without internet", NOT_STARTED);
  expect(
    third.said.includes(`kept, with what was written on it since: console_restored_${back}.`),
    `an undo whose console does not start does not say what is kept:\n${third.said}`,
  );
  byItself(third);
  stands("restored", "after the undo of the second");
  const undone = must(undoing, "the undo of the first, by the command that restore printed");
  expect(
    /is running at/u.test(undone) && runs() && runs("runner"),
    `the board of before was not started, with the runner started by hand:\n${undone}`,
  );
  must("docker compose --profile runner rm --stop --force runner", "the runner was not removed");
  stands("before", "after the undo");
  removeUndone();
  // As a restore made by hand may leave it: no database has the name the console opens.
  must("docker compose stop api", "the console did not stop");
  ask("postgres", "alter database console rename to aside");
  ask("postgres", "create database console_before");
  refusedAtOnce(
    restore("--undo"),
    /console_before is not a console's database/u,
    "an undo that would give the name to no board",
    NAMELESS,
  );
  ask("postgres", "drop database console_before");
  ask("postgres", "alter database aside rename to console_before");
  refused(restore(FOLDER), /these were live once/u, "a restore where no board is live", NAMELESS);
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
  const died = restore(FOLDER, { RIG_FAILS: "alter database|select exists" });
  refused(
    died,
    /does not answer[\s\S]*no space is left on the device[\s\S]*The console was told to stop/u,
    "a restore under a dead database",
    /how it stands is not known here/u,
  );
  expect(!runs(), "the console runs after a restore under a dead database");
  stands("before", "after a restore under a dead database");
  must("./install.sh", "the console did not start");
  // A console that was stopped and does not start again: the command that starts it is printed.
  const down = restore(FOLDER, { RIG_FAILS: "alter database|^start " });
  refused(down, /Its console does not run: /u, "a restore whose console stays down");
  const starting = /did not start again: (docker start .*)$/mu.exec(down.said)?.[1];
  must(starting, "the command that starts it does not run");
  expect(runs(), `the console does not run after ${starting}`);
  // The names are changed and the answer is lost, and the question behind it finds nobody once.
  const mute = restore(FOLDER, { RIG_MUTES: "alter database", RIG_FAILS_ONCE: "select exists" });
  refused(
    mute,
    /did not say that the names of the databases were changed/u,
    "a restore whose change of names was not answered",
    /^restore: this run was stopped after the names were changed: .* Run it again: /mu,
  );
  restores(FOLDER, "the restore");
  expect(runs(), "the restored board was not started");
  // No answer is not one that says a later release moved the board.
  refused(
    restore(`${FOLDER} --no-start`, { RIG_FAILS_ONCE: "count\\(\\*\\) from drizzle" }),
    /does not say which release's board is live/u,
    "a restore that cannot ask which release the board is of",
  );
  // A stop that fails, and one that says it was done and was not.
  for (const how of ["RIG_FAILS", "RIG_SKIPS"]) {
    const ran = restore(`${FOLDER} --no-start`, {
      [how]: how === "RIG_FAILS" ? "compose .* stop " : " stop api migrate",
    });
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
    `(RIG_HOLDS=" stop api migrate" bash "$RIG/its deploy/restore.sh" ${FOLDER} --no-start >"$RIG/first.log" 2>&1; echo $? >"$RIG/first.done") >/dev/null 2>&1 &`,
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
    refusedAtOnce(
      restore(argv),
      /another run of this script is at work here \(.*, since .* UTC\)\. /u,
      `${argv} beside a restore`,
      NOTHING,
    );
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
  shell("docker compose --profile runner down --volumes --remove-orphans --timeout 5");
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
