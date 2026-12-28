#!/usr/bin/env node
// Tests that a restore never loses the board that is live (deploy/restore.sh, upgrading.md,
// "Restoring a backup"), on an installation of its own: the files of this checkout in a folder
// made for the run, the image that is named, and the database compose.yaml names.
//
// Usage: node deploy/test-restore.mjs --image REF [refuses] [copy] [signals] [kills] [undo]
//
//   --image REF   the console's image, which this host has: skillcdn-console:ci in CI, or one
//                 built with `docker build -f deploy/Dockerfile -t skillcdn-console:local .`
//   the names     the parts to run, on an installation of their own; all of them unless named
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
  "usage: node deploy/test-restore.mjs --image REF [refuses] [copy] [signals] [kills] [undo]";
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

const PARTS = { refuses, copy, signals, kills, undo };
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
const folder = `${root}/deploy`;
mkdirSync(`${root}/bin`);
mkdirSync(`${folder}/packs`, { recursive: true });
for (const file of ["compose.yaml", "install.sh", "restore.sh"]) {
  copyFileSync(join(here, file), `${folder}/${file}`);
}

// The docker the script finds: the host's own, which counts the calls that change something and
// stops the script once so many were made, does as if one of them had failed, or lets somebody
// sign in to the live board as the backup is being restored.
const DOCKER = `#!/usr/bin/env bash
case "$*" in
  *" dropdb "* | *" createdb "* | *"pg_restore -U"* | *VERBOSITY=verbose* | *pg_terminate_backend* | *"begin; alter database"* | "compose stop api") changes=true ;;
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
if [ -n "\${RIG_FAILS:-}" ]; then
  case "$*" in *"$RIG_FAILS"*) echo "the rig fails this one" >&2; exit 1 ;; esac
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
    // A hang, and not a machine that is busy: nothing here takes a tenth of it.
    timeout: 10 * 60_000,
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
  const line = `echo $$ >"$RIG/script"; exec bash "$RIG/deploy/restore.sh" ${argv}`;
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

/** The first commands of a page after a mark in it, as whoever keeps a console reads them. */
function commandsOf(page, mark) {
  const guide = readFileSync(join(here, page), "utf8").replaceAll("\r\n", "\n");
  const at = guide.indexOf(mark);
  const commands = /\n *```sh\n([\s\S]*?)\n *```\n/u.exec(at < 0 ? "" : guide.slice(at))?.[1];
  expect(commands !== undefined, `${page} names no commands after "${mark.trim()}"`);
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
     set role rig_plugin; create table rig_plugin.kept (value text); insert into rig_plugin.kept values ('a plugin''s');`,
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
  stands("before", "after what is refused", ONLY);
  expect(runs(), "the console does not run after what is refused");
}

/** A workspace's copy becomes the board of an installation that never knew the workspace's role. */
function copy() {
  const taking = commandsOf("moving.md", "**Copy its database**");
  const name = /--dbname=(cw_[0-9a-f]{16}) /u.exec(taking)?.[1];
  expect(name !== undefined, `moving.md copies no workspace's database: ${taking}`);
  // The board as it was at the backup, in a database that is the workspace's own role's.
  must(
    `docker exec -i "$RIG_BOX" bash -o pipefail`,
    "no workspace was made",
    `psql -X -q -U console -d postgres -v ON_ERROR_STOP=1 -c "create role ${name} superuser" -c "create database ${name} owner ${name} template template0" &&
     pg_dump -U console -d console --exclude-schema=rig_plugin --format=custom | pg_restore -U console -d ${name} --role=${name} --no-owner --no-privileges --exit-on-error &&
     psql -X -q -U console -d ${name} -v ON_ERROR_STOP=1 -c "delete from rig.notes where at = 2"`,
  );
  must(
    `docker exec -i -e PGUSER=console "$RIG_BOX" ${taking.trim()}`,
    "the guide's command took no copy of a workspace",
  );
  must(
    `docker exec -i "$RIG_BOX" psql -X -q -U console -d postgres -v ON_ERROR_STOP=1 -c "drop database ${name}" -c "drop role ${name}"`,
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
  restores("--undo", "the undo of a workspace's copy");
  stands("before", "after the undo of a workspace's copy");
  removeUndone();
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
      refused(ran, /nothing to undo/u, "an undo that was made and is run again");
      break;
    }
    standing(when);
  }
  stands("before", "after the undo that was killed");
  removeUndone();
}

/** A restore, its undo, and a board that lost its name. */
function undo() {
  undoKilled();
  const said = restores(FOLDER, "the restore");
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
  const undone = restores("--undo", "the undo of the first");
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

process.on("exit", () => {
  shell("docker compose down --volumes --remove-orphans --timeout 5");
  rmSync(root, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(130));
}
try {
  const parts = named.length === 0 ? Object.keys(PARTS) : named;
  say(`an installation of ${image}, and a backup of it by the guide's commands`);
  await begin();
  for (const [at, name] of parts.entries()) {
    // Each part begins with the board of before, and its console running.
    if (at > 0 && !runs()) must("./install.sh", "the console did not start");
    say(name);
    PARTS[name]();
  }
  say(`passed: a restore on ${image}`);
} catch (error) {
  process.exitCode = 1;
  const why = error instanceof Failure ? error.message : (error.stack ?? String(error));
  process.stderr.write(`test-restore: failed: ${why}\n`);
}
