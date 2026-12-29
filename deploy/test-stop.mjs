#!/usr/bin/env node
// Tests that a role told to stop has ended soon after its grace, whatever it waits for
// (deploy/README.md, "Process contract"), on the image itself and with the signal a platform
// sends: an `api` with a request that waits, and a `worker` in its first pass, while another
// session holds every table of the database, as a long migration does.
//
// Usage: node deploy/test-stop.mjs --image REF
//
//   --image REF   the console's image, which this host has: skillcdn-console:ci in CI, or one
//                 built with `docker build -f deploy/Dockerfile -t skillcdn-console:local .`
//
// It needs docker and Node.js, and takes about half a minute. The database is the one
// compose.yaml names. Every container and the network is named for the run and removed when it
// ends, however it ends; the api listens on the loopback of this machine alone.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const USAGE = "usage: node deploy/test-stop.mjs --image REF";
const here = dirname(fileURLToPath(import.meta.url));

/** The grace the roles are given, and what an end may take with it, from the signal to the last of the process. */
const GRACE_SECONDS = 2;
const ENDS_WITHIN_MS = 4_000;
/** Far above it: a role that docker has to kill ends with 137, and late. */
const KILLED_AFTER_SECONDS = 30;
const CUT_OFF = "grace period over: what is still under way is cut off";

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

let image;
try {
  image = parseArgs({ options: { image: { type: "string" } } }).values.image;
} catch (error) {
  process.stderr.write(`${error.message}\n`);
}
if (image === undefined) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(64);
}

const run = `console-stop-${Date.now().toString(36)}-${process.pid}`;
const DATABASE = `${run}-db`;
// Lives as long as the run, in a network of its own: one character repeated, no secret.
const PASSWORD = "c".repeat(24);
const DATABASE_URL = `postgres://console:${PASSWORD}@${DATABASE}:5432/console`;
const made = [];

function docker(args) {
  const ran = spawnSync("docker", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  expect(ran.error?.code !== "ENOENT", "docker is not installed");
  return { status: ran.status, stdout: ran.stdout ?? "", said: `${ran.stdout}${ran.stderr}` };
}

function mustDocker(args, what) {
  const ran = docker(args);
  expect(ran.status === 0, `${what}: ${ran.said.trim().split("\n").slice(-12).join("\n")}`);
  return ran.stdout.trim();
}

/** Asks until it is so, for `seconds` at most. */
async function until(what, seconds, asked) {
  const deadline = Date.now() + seconds * 1000;
  while (!(await asked())) {
    expect(Date.now() < deadline, `${what}: not within ${seconds} seconds`);
    await sleep(100);
  }
}

/** One value the database answers, asked under a name that no role of the console has. */
const sql = (statement) =>
  mustDocker(
    [
      ...["exec", DATABASE, "psql", "-U", "console", "-d", "console"],
      ...["-v", "ON_ERROR_STOP=1", "-q", "-A", "-t", "-c", statement],
    ],
    "the database did not answer",
  );

/** How many sessions a role has at the database, or how many of them wait for a lock. */
const sessionsOf = (role, waiting = false) =>
  Number(
    sql(
      `select count(*) from pg_stat_activity where application_name like 'console-${role}%'${waiting ? " and wait_event_type = 'Lock'" : ""}`,
    ),
  );

function start(role, more = []) {
  const container = `${run}-${role}`;
  made.push(container);
  mustDocker(
    [
      ...["run", "-d", "--name", container, "--network", run, "-e", `DATABASE_URL=${DATABASE_URL}`],
      ...["-e", `SHUTDOWN_GRACE_SECONDS=${GRACE_SECONDS}`, ...more, image, role],
    ],
    `the ${role} did not start`,
  );
  return container;
}

/** Holds every table of the database in a session of its own, for as long as the run takes. */
async function holdTables() {
  const lock =
    "do $$ begin execute (select 'lock table ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' in access exclusive mode' from pg_tables where schemaname = 'public'); end $$";
  mustDocker(
    [
      ...["exec", "-d", "-e", "PGAPPNAME=holder", DATABASE, "psql", "-U", "console"],
      ...["-d", "console", "-v", "ON_ERROR_STOP=1"],
      ...["-c", "begin", "-c", lock, "-c", "select pg_sleep(600)"],
    ],
    "nothing holds the tables",
  );
  await until(
    "the tables held",
    30,
    () =>
      sql(
        "select count(*) from pg_stat_activity where application_name = 'holder' and wait_event = 'PgSleep'",
      ) === "1",
  );
}

/**
 * How long a container that was stopped went on after the signal. Both moments are the daemon's:
 * the command that asked for the stop takes a second and more of its own on a busy machine.
 */
function endedAfterMs(container) {
  const state = (field) =>
    mustDocker(["inspect", "--format", `{{.State.${field}}}`, container], `no ${field}`);
  const finished = state("FinishedAt");
  const signals = mustDocker(
    [
      ...["events", "--since", state("StartedAt"), "--until", finished],
      ...["--filter", `container=${container}`, "--filter", "event=kill"],
      ...["--format", "{{.TimeNano}}"],
    ],
    "docker did not say when it sent the signal",
  );
  const [told] = signals.split("\n");
  expect(/^\d+$/u.test(told), `docker sent ${container} no signal it knows of`);
  return Math.round(Date.parse(finished) - Number(told) / 1e6);
}

/** Stops a role that waits for what is held, and holds it to its end. */
async function stops(role, ask = () => {}) {
  const container = `${run}-${role}`;
  await until(`the ${role} waiting for a table`, 60, () => {
    ask();
    return sessionsOf(role, true) > 0;
  });
  mustDocker(
    ["stop", "-t", String(KILLED_AFTER_SECONDS), container],
    `the ${role} was not stopped`,
  );
  const waiting = sessionsOf(role, true);
  const took = endedAfterMs(container);
  const code = mustDocker(["inspect", "--format", "{{.State.ExitCode}}", container], role);
  const said = docker(["logs", container]).said;
  expect(code === "0", `the ${role} ended with ${code}, after ${took} ms`);
  expect(took < ENDS_WITHIN_MS, `the ${role} took ${took} ms, with a grace of ${GRACE_SECONDS} s`);
  expect(said.includes(CUT_OFF), `the ${role} waited for nothing: it did not say "${CUT_OFF}"`);
  expect(waiting === 0, `${waiting} sessions of the ${role} still wait for a table`);
  await until(`no session of the ${role} left`, 10, () => sessionsOf(role) === 0);
  say(`   the ${role}: ended with 0 after ${took} ms, and nothing of it left at the database`);
}

let cleaned = false;
process.on("exit", () => {
  if (!cleaned) {
    cleaned = true;
    if (made.length > 0) docker(["rm", "-f", "-v", ...made]);
    docker(["network", "rm", run]);
  }
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(130));
}

try {
  expect(docker(["image", "inspect", image]).status === 0, `this host has no image ${image}`);
  const compose = readFileSync(join(here, "compose.yaml"), "utf8");
  const database = /\$\{POSTGRES_IMAGE:-([^}\s]+)\}/u.exec(compose)?.[1];
  expect(database !== undefined, "deploy/compose.yaml names no image for the database");
  mustDocker(["network", "create", run], "no network was made for the run");
  made.push(DATABASE);
  mustDocker(
    [
      ...["run", "-d", "--init", "--name", DATABASE, "--network", run],
      ...["--tmpfs", "/var/lib/postgresql", "-e", `POSTGRES_PASSWORD=${PASSWORD}`],
      ...["-e", "POSTGRES_USER=console", "-e", "POSTGRES_DB=console", database],
    ],
    `the database ${database} did not start`,
  );
  // Asked over TCP: while the image sets the database up it answers on its socket alone.
  const isReady = ["exec", DATABASE, "pg_isready", "-h", "127.0.0.1", "-U", "console"];
  await until("the database ready", 90, () => docker(isReady).status === 0);
  mustDocker(
    ["run", "--rm", "--network", run, "-e", `DATABASE_URL=${DATABASE_URL}`, image, "migrate"],
    "migrate failed",
  );
  say("   a database at the image's schema");

  await holdTables();
  const api = start("api", ["-p", "127.0.0.1::11199"]);
  const at = `http://${mustDocker(["port", api, "11199/tcp"], "the api has no port").split("\n")[0]}`;
  const ask = (path) => fetch(`${at}${path}`, { signal: AbortSignal.timeout(20_000) });
  await until("the api listening", 60, () =>
    ask("/healthz").then(
      (answer) => answer.ok,
      () => false,
    ),
  );
  // Readiness asks for the workspace, which is among what is held, and once found is not asked
  // for again: the api was asked nothing before.
  await stops("api", () => void ask("/readyz").catch(() => undefined));
  start("worker");
  await stops("worker");
  const left = "select count(*) from pg_stat_activity where application_name like 'console%'";
  await until("no session of the console left", 10, () => sql(left) === "0");
  say(`passed: a stop of ${image}`);
} catch (error) {
  process.exitCode = 1;
  for (const container of made) {
    say(`--- ${container}\n${docker(["logs", "--tail", "25", container]).said.trim()}`);
  }
  // A failure of the test says what it found; anything else is a fault of this script.
  const why = error instanceof Failure ? error.message : (error.stack ?? String(error));
  process.stderr.write(`test-stop: failed: ${why}\n`);
}
