#!/usr/bin/env node
// Tests an installation the way its operator moves it (deploy/upgrading.md), against an image
// that is built already: CI runs it on the image of its run, and a developer on one built here
// (deploy/README.md, "Testing a move between releases").
//
// Usage: node deploy/test-installation.mjs upgrade --image REF [--from REF] [--back]
//
//   upgrade   Moves an installation up, and back where that is promised. The release before
//             runs `migrate`, `api` and `worker` on an empty database, and a little work is put
//             in: an administrator with a token, a project, a task with a comment and a file,
//             an agent account, and a secret sealed for it. The image under test then runs its
//             `migrate` beside those roles, as a rollout does, and its own roles on the same
//             database, where everything must be as it was, the file byte for byte and the
//             secret opened with the same key. From 0.9.0 on the release before then runs
//             again, its `migrate` first as the compose bundle runs it, on the database as the
//             image left it, and must hold everything too, what was made after moving up among
//             it (ADR-0344). Before 0.9.0 that way back is not promised, and is not tried.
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
const PROJECT = { key: "survey", name: "North channel survey" };
const TASK = "Chart the north channel before the spring tides";
const COMMENT = "The soundings of the first run are attached.";
const LATER = "A second run, noted after the console moved up.";
const FILE_NAME = "soundings.bin";
// Every byte there is, so that a file kept as text somewhere on the way is seen.
const FILE = Uint8Array.from({ length: 1024 }, (_, at) => at % 256);
const AGENT = { handle: "sounder", name: "Sounder", login: "tide-surveys-sounder" };
const SECRET_NAME = "chart.key";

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

function expectSame(actual, expected, what) {
  expect(
    isDeepStrictEqual(actual, expected),
    `${what} is not what it was:\n  expected ${JSON.stringify(expected)}\n  found    ${JSON.stringify(actual)}`,
  );
}

function lastLines(text, count = 3) {
  return text.trim().split("\n").slice(-count).join("\n").trim();
}

/** Runs docker and gives back how it went; what it printed is kept, not shown. */
function docker(args, options = {}) {
  const ran = spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeoutMs,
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

/** Whether the way back from a release is promised: from 0.9.0 on, and not known for an image with no version to its name. */
function backIsPromised(version) {
  if (version === undefined) {
    return false;
  }
  for (let at = 0; at < 3; at += 1) {
    if (version[at] !== BACK_FROM[at]) {
      return version[at] > BACK_FROM[at];
    }
  }
  return true;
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
const DATABASE_URL = `postgres://console:${DATABASE_PASSWORD}@${DATABASE}:5432/console`;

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

function migrate(release, when) {
  const ran = docker([
    ...["run", "--rm", "--network", run, "-e", `DATABASE_URL=${DATABASE_URL}`],
    ...[release.image, "migrate"],
  ]);
  expect(
    ran.status === 0,
    `migrate of ${release.name} ${when} failed with exit code ${ran.status}:\n${lastLines(ran.stdout + ran.stderr, 12)}`,
  );
  say(`   migrate of ${release.name} ${when}: done`);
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

  const project = await ask(api(at, "/projects"), {
    method: "POST",
    as: PERSON_TOKEN,
    body: { key: PROJECT.key, name: PROJECT.name },
  });
  expect(project.status === 201, `no project was made: ${project.said}`);
  const task = await ask(inProject(at, "/tasks"), {
    method: "POST",
    as: PERSON_TOKEN,
    body: { title: TASK },
  });
  expect(task.status === 201, `no task was made: ${task.said}`);
  const written = await comment(at, task.body.id, COMMENT, FILE);
  const fileId = written.files?.[0]?.id;
  expect(typeof fileId === "string", "the comment was answered without its file");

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
  return { personId, taskId: task.body.id, fileId, comments: [COMMENT], events: [] };
}

/**
 * Holds a release to what the installation held: the person and their token, the project, the
 * task, its comments, the file byte for byte, the agent account, the secret sealed for it, and
 * every event of the project's record seen so far.
 */
async function holds(at, held, who) {
  const me = await ask(api(at, "/me"), { as: PERSON_TOKEN });
  expect(
    me.status === 200 && me.body?.person?.id === held.personId,
    `the person's token does not sign them in under ${who}: ${me.said}`,
  );
  const projects = await ask(api(at, "/projects"), { as: PERSON_TOKEN });
  expectSame(
    projects.body?.items?.map(({ key, name }) => [key, name]),
    [[PROJECT.key, PROJECT.name]],
    `the projects under ${who}`,
  );
  const task = await ask(inProject(at, `/tasks/${held.taskId}`), { as: PERSON_TOKEN });
  expect(task.status === 200, `the task is not answered under ${who}: ${task.said}`);
  expectSame(task.body.title, TASK, `the task's title under ${who}`);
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
    agents.body?.items?.map(({ person, manager }) => [person.handle, person.name, manager?.id]),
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

  say(`1. An installation under ${before.name}`);
  migrate(before, "on an empty database");
  const first = await serve("before", before, at);
  const held = await settle(at);
  const was = await holds(at, held, before.name);
  say(
    `   it answers as ${was}: a person, a project, a task with a comment and a file, an agent account and a secret sealed for it`,
  );

  say(`2. Moving up to ${under.name}`);
  // A rollout migrates first and rolls the roles after: those of the release before keep
  // serving on the migrated database meanwhile (deploy/README.md, "Rollout contract").
  migrate(under, "beside the running roles");
  if (promised || back) {
    await ready(at, before.name);
    await holds(at, held, `${before.name} on the migrated database`);
    say("   the release before still serves everything on the migrated database");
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
  await holds(at, held, under.name);
  say(`   it answers as ${now}, and everything the installation held is there`);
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
  migrate(before, "on the database as the image left it");
  const again = await serve("back", before, at);
  const then = await holds(at, held, `${before.name} after moving back`);
  expect(then === was, `the release moved back to answers as ${then}, and was ${was}`);
  say("   everything is there, what was made after moving up too");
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
