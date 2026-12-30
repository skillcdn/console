// Holds the installation's script (deploy/install.sh) to what it says of a move between
// releases (ADR-0345, deploy/upgrading.md): which release --update moves to, what it refuses
// and what it leaves as it was, and what it says where the console does not start. The script
// runs whole, under bash, against a remote of invented releases made here with git, and a
// docker that only writes down what it was asked: no container is started and nothing is
// pulled. Where no bash is found beside git, as on a Windows without Git Bash, nothing is tried.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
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
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import process from "node:process";
import { after, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder } from "./git-env.mjs";

const SCRIPT = fileURLToPath(new URL("../deploy/install.sh", import.meta.url));
const REGISTRY = "ghcr.io/skillcdn/console";
const RELEASES = ["0.8.3", "0.9.0", "0.9.1", "0.9.2", "0.10.0"];
/** The releases of a remote that is further on: two lines and more past the one an installation is on. */
const LATER = ["0.9.0", "0.10.0", "0.10.1", "0.11.0", "0.11.2", "1.0.0"];
const LABEL = "org.opencontainers.image.version";
const tagOf = (version) => `@skillcdn/console@${version}`;
const SCRATCH = ofAScratchFolder();

/**
 * The bash that runs the script, and the directories of the tools it is run with. On Windows it
 * is git's own, where another of that name may be a different system's: the one under `usr`,
 * which takes the PATH it is given, and not the one that puts its own tools before it.
 */
function findBash() {
  if (process.platform !== "win32") {
    return { bash: "bash", tools: [] };
  }
  const home = join(
    execFileSync("git", ["--exec-path"], { env: SCRATCH, encoding: "utf8" }).trim(),
    "..",
    "..",
    "..",
  );
  const bash = join(home, "usr", "bin", "bash.exe");
  return existsSync(bash)
    ? { bash, tools: [join(home, "usr", "bin"), join(home, "mingw64", "bin")] }
    : undefined;
}

const found = findBash();
const skip = found === undefined ? "no bash beside git on this machine" : false;
const bash = found?.bash;
const root = realpathSync(mkdtempSync(join(tmpdir(), "install-move-"))).replaceAll("\\", "/");
after(() => rmSync(root, { recursive: true, force: true }));

// A docker that starts nothing. It writes each call down, answers a pull with a digest made of
// the name, remembers which release each digest is, and says of an image, and of the console's
// container, the release its label names, as the images of the releases do. It has installations
// of the names in RIG_TAKEN already where some are said: their containers are of the folder
// RIG_FOLDER, and their database opens with RIG_OPENS_WITH, or does with a password what
// RIG_DATABASE says. Of the password it says what compose does: the shell's, then the file's.
const DOCKER = `#!/usr/bin/env bash
echo "docker $*" >>"$RIG_LOG"
version_of() {
  local ref=$1 tag
  case "$ref" in
    *@sha256:*) sed -n "s/^\${ref##*@} //p" "$RIG_IMAGES" 2>/dev/null | tail -n 1 ;;
    *:*) tag=\${ref##*:}; case "$tag" in *[!0-9.]*) echo "\${RIG_MEANS:-}" ;; *) echo "$tag" ;; esac ;;
  esac
}
name=$(printf '%s ' "$*" | sed -n 's/.*project=\\([^ ]*\\) .*/\\1/p')
taken=
case " \${RIG_TAKEN:-} " in *" $name "*) taken=$name ;; esac
case "$1 \${2:-}" in
  "pull "*)
    digest=sha256:$(printf '%064x' "$(printf '%s' "$2" | cksum | cut -d' ' -f1)")
    tag=\${2##*:}
    case "$tag" in *[!0-9.]*) tag=\${RIG_MEANS:-} ;; esac
    echo "$digest $tag" >>"$RIG_IMAGES"
    echo "Digest: $digest" ;;
  "image inspect")
    if [ "\${3:-}" = --format ] && [ -z "\${RIG_NO_LABEL:-}" ]; then version_of "$5"; fi ;;
  "compose up")
    echo "UP $(sed -n 's/^CONSOLE_IMAGE=//p' .env | cut -d@ -f1) files $(sed -n 's/^  "version": "\\(.*\\)",$/\\1/p' ../packages/console/package.json) $(sed -n 5p compose.yaml)\${COMPOSE_PROJECT_NAME:+ as $COMPOSE_PROJECT_NAME}" >>"$RIG_LOG"
    [ -z "\${RIG_UP_FAILS:-}" ] || { echo "service \\"migrate\\" didn't complete successfully: exit 70" >&2; exit 1; } ;;
  "compose ps")
    case "$*" in
      *"-aq"*) [ -n "\${RIG_NO_CONSOLE:-}" ] || echo abc ;;
      *"--status running"*) { [ -n "\${RIG_UP_FAILS:-}" ] && [ -z "\${RIG_STILL_RUNS:-}" ]; } || echo abc ;;
      *) echo abc ;;
    esac ;;
  "inspect --format")
    case "$3" in
      *working_dir*) echo "\${RIG_FOLDER:-}" ;;
      *Config.Env*) echo "POSTGRES_PASSWORD=\${RIG_PASSWORD:-}" ;;
      *Health*) echo "\${RIG_HEALTH:-healthy}" ;;
      *) [ -n "\${RIG_NO_LABEL:-}" ] || echo "\${RIG_RUNS:-}" ;;
    esac ;;
  "ps -aq") [ -z "$taken" ] || [ -z "\${RIG_FOLDER:-}" ] || echo box ;;
  "ps -q") case " \${RIG_PORTS:-} " in *" \${4#publish=} "*) echo box ;; esac ;;
  "volume ls") [ -z "$taken" ] || echo "\${taken}_postgres-data" ;;
  "compose config")
    line=$(sed -nE 's/^(export )?POSTGRES_PASSWORD *= *//p' .env 2>/dev/null | tail -n 1 | sed -E "s/ +#.*$//; s/^(['\\"])(.*)['\\"]$/\\2/")
    [ -n "\${POSTGRES_PASSWORD:-$line}" ] || { echo "required variable POSTGRES_PASSWORD is missing a value" >&2; exit 1; }
    printf '{\n  "services": {\n        "POSTGRES_PASSWORD": "%s",\n' "$(printf '%s' "\${POSTGRES_PASSWORD:-$line}" | sed 's/\\$/$$/g; s/&/\\\\u0026/g')" ;;
  "exec -e")
    [ -z "\${RIG_OPENS_WITH:-}" ] || { [ "$PGPASSWORD" = "$RIG_OPENS_WITH" ] && RIG_DATABASE=opens || RIG_DATABASE=refuses; }
    case "\${RIG_DATABASE:-}" in
      opens) echo 1 ;;
      refuses) echo 'psql: error: FATAL:  password authentication failed for user "console"' >&2; exit 2 ;;
      *) echo "Error response from daemon: container box is not running" >&2; exit 1 ;;
    esac ;;
  "compose exec") version_of "$(sed -n 's/^CONSOLE_IMAGE=//p' .env)" ;;
esac
exit 0
`;

// What the script is run with: its own git is a scratch folder's too, and whoever commits in a
// step it printed is the rig.
const env = {
  ...SCRATCH,
  PATH: [`${root}/bin`, ...(found?.tools ?? []), process.env.PATH].join(delimiter),
  RIG_IMAGES: `${root}/images`,
  GIT_AUTHOR_NAME: "rig",
  GIT_AUTHOR_EMAIL: "rig@example.test",
  GIT_COMMITTER_NAME: "rig",
  GIT_COMMITTER_EMAIL: "rig@example.test",
};
const git = (folder, ...argv) =>
  execFileSync("git", ["-c", "user.name=rig", "-c", "user.email=rig@example.test", ...argv], {
    cwd: folder,
    env: SCRATCH,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

/**
 * The remote: one commit and one tag a release, each with the script under test and files that
 * say whose they are. The releases named in `unmoving` have a script that knows no other release
 * instead, as every one before 0.9.0 has.
 */
function makeOrigin(name, releases, unmoving = []) {
  const origin = `${root}/${name}`;
  mkdirSync(`${origin}/deploy`, { recursive: true });
  mkdirSync(`${origin}/packages/console`, { recursive: true });
  git(origin, "init", "--quiet", "--initial-branch", "main");
  writeFileSync(`${origin}/deploy/.gitignore`, ".env\npacks/\n");
  for (const version of releases) {
    if (unmoving.includes(version)) {
      writeFileSync(
        `${origin}/deploy/install.sh`,
        "#!/usr/bin/env bash\necho unknown option: $1\n",
      );
    } else {
      copyFileSync(SCRIPT, `${origin}/deploy/install.sh`);
    }
    writeFileSync(
      `${origin}/packages/console/package.json`,
      `{\n  "name": "@skillcdn/console",\n  "version": "${version}",\n  "private": true\n}\n`,
    );
    writeFileSync(
      `${origin}/deploy/compose.yaml`,
      `# compose of ${version}\nservices:\n  api: {}\nvolumes:\n  data: the release's\nname: skillcdn-console\n`,
    );
    git(origin, "add", "--all");
    git(origin, "commit", "--quiet", "-m", `release ${version}`);
    git(origin, "tag", tagOf(version));
  }
  // What a branch holds past its last release: the remote's, and no release's yet.
  writeFileSync(`${origin}/deploy/compose.yaml`, "# compose of the work since\n");
  git(origin, "commit", "--quiet", "--all", "-m", "work since the last release");
  return pathToFileURL(origin).href;
}

/** A program of the given name that does what its one line says, in a directory to put first on PATH. */
function program(directory, name, body) {
  mkdirSync(`${root}/${directory}`, { recursive: true });
  writeFileSync(`${root}/${directory}/${name}`, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(`${root}/${directory}/${name}`, 0o755);
}

let origin;
let later;
let before;
if (!skip) {
  mkdirSync(`${root}/bin`);
  writeFileSync(`${root}/bin/docker`, DOCKER);
  chmodSync(`${root}/bin/docker`, 0o755);
  // A wait that is over at once: the script asks twice whether the console is ready, and no time passes between.
  program("quick", "seq", "echo 1; echo 2");
  program("quick", "sleep", "exit 0");
  origin = makeOrigin("origin", RELEASES);
  later = makeOrigin("later", LATER);
  before = makeOrigin("before", ["0.8.3", "0.9.0"], ["0.8.3"]);
}
const quick = { PATH: `${root}/quick${delimiter}${env.PATH}` };

/**
 * An installation: a clone at a release's tag, with the settings a run of that release left, or
 * none where `image` is null. With no version, a clone of the branch, at the remote's last commit.
 */
function installed(
  name,
  version,
  image = `${REGISTRY}:${version}`,
  { shallow = false, remote = origin } = {},
) {
  const folder = `${root}/${name}`;
  rmSync(folder, { recursive: true, force: true });
  if (shallow) {
    git(root, "clone", "--quiet", "--depth", "1", "--branch", tagOf(version), remote, folder);
  } else {
    git(root, "clone", "--quiet", remote, folder);
    if (version !== null) {
      git(folder, "checkout", "--quiet", "--detach", tagOf(version));
    }
  }
  if (image !== null) {
    writeFileSync(`${folder}/deploy/.env`, `POSTGRES_PASSWORD=rig\nCONSOLE_IMAGE=${image}\n`);
  }
  writeFileSync(`${folder}.log`, "");
  return folder;
}

/** One line run under bash in an installation's `deploy/`: how it ended and everything it said. */
function shell(folder, argv, more = {}) {
  return new Promise((resolve) => {
    execFile(
      bash,
      argv,
      {
        cwd: `${folder}/deploy`,
        env: { ...env, RIG_LOG: `${folder}.log`, ...more },
        encoding: "utf8",
        // What bounds a run that hangs, and no measure of one that is slow: a run is a hundred
        // programs one after the other, on a machine that may be busy with a whole check.
        timeout: 300_000,
      },
      (error, stdout, stderr) => {
        const status = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
        resolve({ status, said: `${stdout}${stderr}` });
      },
    );
  });
}
/** One run of the script in an installation. */
const run = (folder, args, more) => shell(folder, ["./install.sh", ...args], more);

/** What an installation is: the release its files are of, the image its settings name, and whose its compose file is. */
function state(folder) {
  const files = /"version": "(.*)"/.exec(
    readFileSync(`${folder}/packages/console/package.json`, "utf8"),
  )[1];
  const settings = readFileSync(`${folder}/deploy/.env`, "utf8");
  const image = /^CONSOLE_IMAGE=(.*)$/m.exec(settings)?.[1].replace(/@sha256:.*/, "");
  return {
    files,
    image,
    volume: readFileSync(`${folder}/deploy/compose.yaml`, "utf8").split("\n")[4],
  };
}
const at = (version, image = `${REGISTRY}:${version}`) => ({
  files: version,
  image,
  volume: "  data: the release's",
});
const logged = (folder) => readFileSync(`${folder}.log`, "utf8").split("\n");
/** The starts of an installation since it was made: the image, the release of the files and whose compose file. */
const started = (folder) => logged(folder).filter((line) => line.startsWith("UP "));
const asked = (folder, what) => logged(folder).filter((line) => line.startsWith(`docker ${what}`));
/** What the script said from the line that begins so, to its end. */
function from(said, beginning) {
  const lines = said.trim().split("\n");
  const first = lines.findIndex((line) => line.startsWith(beginning));
  assert.notEqual(first, -1, said);
  return lines.slice(first);
}

/** The commands a refusal prints to be run, in their order. */
const stepsOf = (said) =>
  said
    .split("\n")
    .filter((line) => /^ {2}git -C \S+ (fetch|branch|rebase|merge) /.test(line))
    .map((line) => line.trim());
/** Runs the commands a refusal printed, as many as are expected, each as it is printed. */
async function carried(folder, said, count) {
  const steps = stepsOf(said);
  assert.equal(steps.length, count, said);
  for (const step of steps) {
    const taken = await shell(folder, ["-c", step]);
    assert.equal(taken.status, 0, `${step}\n${taken.said}`);
  }
}
/** So many commits of the operator's own, each of a file of its own; the id of the last. */
function commits(folder, count) {
  for (let one = 1; one <= count; one += 1) {
    writeFileSync(`${folder}/deploy/ours-${one}`, `${one}\n`);
    git(folder, "add", "--all");
    git(folder, "commit", "--quiet", "--allow-empty", "-m", `our change ${one}`);
  }
  return git(folder, "rev-parse", "HEAD").trim();
}

describe("install.sh, moving between releases", { concurrency: 8, skip }, () => {
  test("--help prints the usage whole, from its first line to its last option", async () => {
    const folder = installed("help", "0.9.0");
    const helped = await run(folder, ["--help"]);
    assert.equal(helped.status, 0, helped.said);
    const lines = helped.said.trim().split("\n");
    assert.match(lines[0], /^Makes the smallest install on this host/);
    assert.match(lines.at(-1), /^ {2}--no-start {5}pull the image, write the settings and stop$/);
    assert.match(helped.said, /^ {2}--update /m);
    assert.match(helped.said, /^ {2}--release VERSION$/m);
    assert.deepEqual(asked(folder, ""), []);
  });

  test("--update moves to the newest release of the line the installation is on, and says where a newer line is", async () => {
    const folder = installed("line", "0.9.0");
    const moved = await run(folder, ["--update"]);
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.9.2"));
    assert.match(moved.said, /SkillCDN Console 0\.9\.2 is running/);
    // One line, the last, names the newer line, the way across and what is read first.
    const lines = moved.said.split("\n").filter((line) => line.includes("0.10.0"));
    assert.equal(lines.length, 1, moved.said);
    assert.equal(lines[0], moved.said.trim().split("\n").at(-1));
    assert.match(lines[0], /--release 0\.10\.0$/);
    assert.match(lines[0], /Breaking:/);
    assert.match(lines[0], /CHANGELOG\.md/);
    // Asked again, nothing moves, and the newer line is still said.
    const again = await run(folder, ["--update"]);
    assert.equal(again.status, 0, again.said);
    assert.match(again.said, /these files are of 0\.9\.2 already/);
    assert.match(again.said, /--release 0\.10\.0/);
    assert.deepEqual(state(folder), at("0.9.2"));
    // The line is crossed by name, and nothing is said of a newer one from there.
    const crossed = await run(folder, ["--release", "0.10.0"]);
    assert.equal(crossed.status, 0, crossed.said);
    assert.deepEqual(state(folder), at("0.10.0"));
    assert.doesNotMatch(crossed.said, /newer line/);
    const last = await run(folder, ["--update"]);
    assert.equal(last.status, 0, last.said);
    assert.doesNotMatch(last.said, /newer line/);
    assert.deepEqual(state(folder), at("0.10.0"));
  });

  test("--update names the next line alone where more are out, with what that line took away, and the lines after it", async () => {
    const folder = installed("lines", "0.9.0", undefined, { remote: later });
    const moved = await run(folder, ["--update"]);
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.9.0"));
    const last = moved.said.trim().split("\n").at(-1);
    assert.match(last, /^Newer lines of versions are out, 0\.10, 0\.11, 1\.0, /);
    assert.match(last, /Breaking: from 0\.10\.0 to 0\.10\.1 \(/);
    assert.match(last, /install\.sh --release 0\.10\.1$/);
    // From there the next is the one after, and past the last none is said.
    const crossed = await run(folder, ["--release", "0.10.1"]);
    assert.equal(crossed.status, 0, crossed.said);
    const next = (await run(folder, ["--update"])).said.trim().split("\n").at(-1);
    assert.match(next, /^Newer lines of versions are out, 0\.11, 1\.0, /);
    assert.match(next, /Breaking: from 0\.11\.0 to 0\.11\.2 \(/);
    assert.match(next, /install\.sh --release 0\.11\.2$/);
    await run(folder, ["--release", "0.11.2", "--no-start"]);
    const one = (await run(folder, ["--update", "--no-start"])).said.trim().split("\n").at(-1);
    assert.match(one, /^A newer line of versions is out, 1\.0, .*Breaking: under 1\.0\.0 \(/);
    assert.match(one, /install\.sh --release 1\.0\.0$/);
  });

  test("--update with --no-start moves the files, starts nothing and still says where a newer line is", async () => {
    const folder = installed("unstarted", "0.9.0");
    const moved = await run(folder, ["--update", "--no-start"]);
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.9.2"));
    assert.deepEqual(started(folder), []);
    assert.match(moved.said.trim().split("\n").at(-1), /--release 0\.10\.0$/);
  });

  test("--update follows the line of what runs where the files are of another release", async () => {
    // An installation whose settings name no number is on the line its image's label says.
    const folder = installed("label", "0.9.0", `${REGISTRY}:latest`);
    const moved = await run(folder, ["--update"], { RIG_MEANS: "0.9.1" });
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.9.2"));
    // What runs is the console's container: the host's image of that name may be a newer one, pulled since.
    const pulled = installed("pulled", "0.9.0", `${REGISTRY}:latest`);
    const stayed = await run(pulled, ["--update"], { RIG_RUNS: "0.9.1", RIG_MEANS: "0.10.0" });
    assert.equal(stayed.status, 0, stayed.said);
    assert.deepEqual(state(pulled), at("0.9.2"));
    // Files of the line before under a console of the next are moved to the line of the console, never back to their own.
    const ahead = installed("ahead", "0.9.0", `${REGISTRY}:0.10.0`);
    const followed = await run(ahead, ["--update"]);
    assert.equal(followed.status, 0, followed.said);
    assert.deepEqual(state(ahead), at("0.10.0"));
    assert.doesNotMatch(followed.said, /newer line/);
    // Where nothing runs yet, the files say the line.
    const plain = installed("fresh", "0.9.0", null);
    const first = await run(plain, ["--update"]);
    assert.equal(first.status, 0, first.said);
    assert.deepEqual(state(plain), at("0.9.2"));
  });

  test("--update and --release refuse where the checkout holds commits of its own, name them and say how they are carried over", async () => {
    const folder = installed("own", "0.9.0");
    const compose = `${folder}/deploy/compose.yaml`;
    writeFileSync(
      compose,
      readFileSync(compose, "utf8").replace("the release's", "the operator's"),
    );
    git(folder, "commit", "--quiet", "--all", "-m", "our volume, kept on the big disk");
    const short = git(folder, "rev-parse", "--short", "HEAD").trim();
    const before = state(folder);
    assert.equal(before.volume, "  data: the operator's");
    for (const args of [
      ["--release", "0.9.1"],
      ["--update"],
      ["--release", "0.9.1", "--no-start"],
    ]) {
      const refused = await run(folder, args);
      assert.equal(refused.status, 1, refused.said);
      assert.match(
        refused.said,
        new RegExp(`^ {2}${short} our volume, kept on the big disk$`, "m"),
      );
      assert.match(refused.said, /Nothing was changed/);
      assert.deepEqual(state(folder), before);
      assert.deepEqual(started(folder), []);
      assert.deepEqual(asked(folder, "pull"), []);
    }
    // The way it names is taken as it is printed, line by line, and the change arrives with the release.
    const refused = await run(folder, ["--release", "0.9.1", "--port", "8080"]);
    await carried(folder, refused.said, 3);
    assert.match(readFileSync(`${folder}/deploy/.env`, "utf8"), /^CONSOLE_PORT=8080$/m);
    assert.deepEqual(state(folder), {
      files: "0.9.1",
      image: `${REGISTRY}:0.9.1`,
      volume: "  data: the operator's",
    });
    // Nothing was started from the release's files alone: the one start had the operator's volume.
    assert.deepEqual(started(folder), [`UP ${REGISTRY}:0.9.1 files 0.9.1   data: the operator's`]);
  });

  test("commits of a shallow clone, one of them in the release already, are carried over by the same three lines", async () => {
    const folder = installed("carried", "0.9.0", undefined, { shallow: true });
    // What the next release has too: the operator's own copy of a change that was made there.
    const compose = `${folder}/deploy/compose.yaml`;
    writeFileSync(compose, readFileSync(compose, "utf8").replace("of 0.9.0", "of 0.9.1"));
    git(folder, "commit", "--quiet", "--all", "-m", "taken from the release to come");
    const last = commits(folder, 5);
    const refused = await run(folder, ["--release", "0.9.1"]);
    assert.equal(refused.status, 1, refused.said);
    // Five are named, and the rest by the command that lists them.
    assert.match(refused.said, /no release has, 6 in all/);
    const named = refused.said.split("\n").filter((line) => /^ {2}[0-9a-f]{7,} /.test(line));
    assert.equal(named.length, 5, refused.said);
    assert.doesNotMatch(refused.said, /taken from the release to come/);
    const rest = refused.said.split("\n").find((line) => line.startsWith("  ... and the rest: "));
    const listed = await shell(folder, ["-c", rest.slice("  ... and the rest: ".length)]);
    assert.equal(listed.said.trim().split("\n").length, 6, listed.said);
    await carried(folder, refused.said, 3);
    assert.deepEqual(state(folder), at("0.9.1"));
    assert.equal(readFileSync(`${folder}/deploy/ours-5`, "utf8"), "5\n");
    assert.equal(
      git(folder, "rev-parse", "HEAD~5"),
      git(folder, "rev-parse", `${tagOf("0.9.1")}^0`),
    );
    assert.equal(git(folder, "rev-parse", "kept-0.9.0").trim(), last);
  });

  test("where git stops at a conflict, nothing is started from files that hold its marks", async () => {
    const folder = installed("conflict", "0.9.0");
    writeFileSync(`${folder}/deploy/compose.yaml`, "# compose of ours\nservices: {}\n");
    git(folder, "commit", "--quiet", "--all", "-m", "a compose file of our own");
    const refused = await run(folder, ["--release", "0.9.1"]);
    const steps = stepsOf(refused.said);
    assert.equal(steps.length, 3, refused.said);
    for (const step of steps.slice(0, 2)) {
      assert.equal((await shell(folder, ["-c", step])).status, 0, step);
    }
    const stopped = await shell(folder, ["-c", steps[2]]);
    assert.notEqual(stopped.status, 0, stopped.said);
    assert.match(refused.said, /git rebase --continue/);
    assert.deepEqual(started(folder), []);
    assert.deepEqual(asked(folder, "pull"), []);
  });

  test("commits with a merge among them are not taken apart: the release is merged into them", async () => {
    // An operator who followed the branch by merging it: the remote's own commits came with it.
    const folder = installed("merged", "0.8.3");
    git(folder, "checkout", "--quiet", "-b", "ours");
    commits(folder, 1);
    git(folder, "merge", "--quiet", "--no-edit", tagOf("0.9.0"));
    commits(folder, 2);
    const refused = await run(folder, ["--release", "0.9.2"]);
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /There is a merge among them/);
    assert.doesNotMatch(refused.said, /rebase|cherry-pick/);
    assert.deepEqual(started(folder), []);
    await carried(folder, refused.said, 2);
    assert.deepEqual(state(folder), at("0.9.2"));
    assert.equal(readFileSync(`${folder}/deploy/ours-2`, "utf8"), "2\n");
    // Back to a release what is there already holds, no merge leads.
    const back = await run(folder, ["--release", "0.9.0"]);
    assert.equal(back.status, 1, back.said);
    assert.match(back.said, /take a clone of 0\.9\.0/);
    assert.deepEqual(stepsOf(back.said), []);
    assert.deepEqual(state(folder), at("0.9.2"));
  });

  test("the files of 0.8.3, whose script knows no other release, are moved by the script of 0.9.0 that is put beside it", async () => {
    // The lines of the guide, as it prints them (deploy/upgrading.md, "Moving to a newer release").
    const guide = readFileSync(
      fileURLToPath(new URL("../deploy/upgrading.md", import.meta.url)),
      "utf8",
    );
    const block = guide.slice(guide.indexOf("**Files of a release before 0.9.0**"));
    const lines = /```sh\n(.*?)```/s.exec(block)[1].trim();
    const old = (name) => {
      const folder = installed(name, "0.8.3", undefined, { remote: before });
      assert.doesNotMatch(readFileSync(`${folder}/deploy/install.sh`, "utf8"), /--release/);
      return folder;
    };
    const plain = old("byhand");
    const moved = await shell(plain, ["-c", `set -e\n${lines}`]);
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(plain), at("0.9.0"));
    assert.deepEqual(started(plain), [`UP ${REGISTRY}:0.9.0 files 0.9.0   data: the release's`]);
    assert.equal(git(plain, "status", "--porcelain").trim(), "");
    // What an operator committed there stops it, and the lines it prints are run as they are.
    const folder = old("byhandours");
    const compose = `${folder}/deploy/compose.yaml`;
    writeFileSync(
      compose,
      readFileSync(compose, "utf8").replace("the release's", "the operator's"),
    );
    git(folder, "commit", "--quiet", "--all", "-m", "our volume");
    const refused = await shell(folder, ["-c", `set -e\n${lines}`]);
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, / our volume$/m);
    assert.deepEqual(started(folder), []);
    await carried(folder, refused.said, 3);
    assert.deepEqual(started(folder), [`UP ${REGISTRY}:0.9.0 files 0.9.0   data: the operator's`]);
  });

  test("commits that share none with the releases are refused too, and no way to carry them is made up", async () => {
    const folder = installed("apart", "0.9.0");
    git(folder, "checkout", "--quiet", "--orphan", "ours");
    git(folder, "commit", "--quiet", "-m", "everything, written anew");
    const refused = await run(folder, ["--release", "0.9.1"]);
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /everything, written anew/);
    assert.match(refused.said, /Nothing was changed/);
    assert.match(refused.said, /shares no commit with the releases/);
    assert.deepEqual(stepsOf(refused.said), []);
    assert.deepEqual(state(folder), at("0.9.0"));
    assert.deepEqual(asked(folder, "pull"), []);
  });

  test("--update and --release refuse a file of the checkout that was changed and not committed", async () => {
    const folder = installed("changed", "0.9.0");
    writeFileSync(`${folder}/deploy/compose.yaml`, "# mine\n");
    const refused = await run(folder, ["--release", "0.9.1"]);
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /files of this checkout were changed here/);
    assert.equal(state(folder).files, "0.9.0");
    assert.deepEqual(started(folder), []);
    assert.deepEqual(asked(folder, "pull"), []);
  });

  test("a run that was not asked to moves no installation back, whatever its settings name the image by", async () => {
    // The settings name the image by a tag that is no number, by its digest alone, or by nothing: its label says the release.
    for (const image of [`${REGISTRY}:latest`, `${REGISTRY}@sha256:${"1".repeat(64)}`, REGISTRY]) {
      const folder = installed("unnumbered", "0.9.0", image);
      const before = state(folder);
      const refused = await run(folder, ["--port", "8080"], {
        RIG_MEANS: "0.9.2",
        RIG_RUNS: "0.9.2",
      });
      assert.equal(refused.status, 1, `${image}\n${refused.said}`);
      assert.match(
        refused.said,
        /runs 0\.9\.2, and these files are of 0\.9\.0: running them would move it back/,
      );
      assert.deepEqual(state(folder), before);
      // Where neither the settings, the container nor the image say it, the script stops, asked to update or not.
      for (const args of [["--port", "8080"], ["--update"]]) {
        const blind = await run(folder, args, { RIG_NO_LABEL: "1" });
        assert.equal(blind.status, 1, `${image}\n${blind.said}`);
        assert.match(blind.said, /nothing here says which release this installation runs/);
        assert.deepEqual(state(folder), before);
      }
      assert.deepEqual(started(folder), []);
      assert.deepEqual(asked(folder, "pull"), []);
    }
    // The same image under files of the release it is, or of a newer one, goes on.
    const older = installed("older", "0.9.0", `${REGISTRY}:latest`);
    const forward = await run(older, [], { RIG_MEANS: "0.8.3", RIG_RUNS: "0.8.3" });
    assert.equal(forward.status, 0, forward.said);
    assert.deepEqual(state(older), at("0.9.0"));
    // Where the container says nothing, the image the settings name says it.
    const stopped = installed("stopped", "0.9.0", `${REGISTRY}:latest`);
    const refused = await run(stopped, [], { RIG_MEANS: "0.9.1" });
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /runs 0\.9\.1, and these files are of 0\.9\.0/);
    // Where the settings name a number, as before, and nothing else is asked.
    const folder = installed("numbered", "0.9.0", `${REGISTRY}:0.9.2`);
    const numbered = await run(folder, [], { RIG_RUNS: "0.9.0", RIG_MEANS: "0.9.0" });
    assert.equal(numbered.status, 1, numbered.said);
    assert.match(numbered.said, /runs 0\.9\.2, and these files are of 0\.9\.0/);
    assert.deepEqual(
      logged(folder).filter((line) => line.includes(LABEL)),
      [],
    );
  });

  test("an image of the installation's own is kept, and its label is asked nothing", async () => {
    // Its builder may have written a version of their own there, which is no release of the console.
    const ours = "registry.example.test/ours:3.2.1";
    const folder = installed("ours", "0.9.0", ours);
    const plain = await run(folder, [], { RIG_RUNS: "3.2.1", RIG_MEANS: "3.2.1" });
    assert.equal(plain.status, 0, plain.said);
    assert.deepEqual(state(folder), at("0.9.0", ours));
    const moved = await run(folder, ["--update"], { RIG_RUNS: "3.2.1", RIG_MEANS: "3.2.1" });
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.9.2", ours));
    assert.match(moved.said, /runs an image of its own/);
    assert.deepEqual(
      logged(folder).filter((line) => line.includes(LABEL)),
      [],
    );
    assert.deepEqual(asked(folder, "pull"), []);
  });

  test("--update refuses to move back where the remote knows fewer releases than what runs, and --release goes there by name", async () => {
    const folder = installed("behind", "0.9.2");
    // A mirror that stood still: the same commits, without the tags of the two newest releases.
    git(root, "clone", "--quiet", "--bare", origin, `${root}/mirror`);
    git(`${root}/mirror`, "tag", "--delete", tagOf("0.9.2"), tagOf("0.10.0"));
    git(folder, "remote", "set-url", "origin", pathToFileURL(`${root}/mirror`).href);
    const refused = await run(folder, ["--update"]);
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /runs 0\.9\.2/);
    assert.match(refused.said, /would move it back/);
    assert.match(refused.said, /--release 0\.9\.1$/m);
    assert.deepEqual(state(folder), at("0.9.2"));
    assert.deepEqual(started(folder), []);
    assert.deepEqual(asked(folder, "pull"), []);
    const named = await run(folder, ["--release", "0.9.1"]);
    assert.equal(named.status, 0, named.said);
    assert.deepEqual(state(folder), at("0.9.1"));
    // A remote that knows no release of the installation's line is followed nowhere.
    git(`${root}/mirror`, "tag", "--delete", tagOf("0.9.0"), tagOf("0.9.1"));
    const lost = await run(folder, ["--update"]);
    assert.equal(lost.status, 1, lost.said);
    assert.match(lost.said, /names no release of the line this installation is on, 0\.9 /);
    assert.deepEqual(state(folder), at("0.9.1"));
  });

  test("--release takes a version, and nothing in its place", async () => {
    const folder = installed("unnamed", "0.9.1");
    for (const args of [
      ["--release", ""],
      ["--release"],
      ["--release", "--no-start"],
      ["--release", "0.9"],
      ["--release", "0.9.1;id"],
      ["--release", " 0.9.2"],
      ["--update", "--release", ""],
    ]) {
      const refused = await run(folder, args);
      assert.equal(refused.status, 1, `${JSON.stringify(args)}\n${refused.said}`);
      assert.match(refused.said, /--release (takes|is) a version/, JSON.stringify(args));
      assert.deepEqual(state(folder), at("0.9.1"), JSON.stringify(args));
      assert.deepEqual(asked(folder, "pull"), [], JSON.stringify(args));
      assert.deepEqual(started(folder), [], JSON.stringify(args));
    }
  });

  test("--update shows git's own words where git refuses the checkout", async (t) => {
    // A git from before 2.35.2 acts on whoever's checkout, so there is no refusal to show.
    const said = execFileSync("git", ["--version"], { env: SCRATCH, encoding: "utf8" });
    const [major, minor, patch] = said.match(/\d+/g).map(Number);
    if (major * 1e6 + minor * 1e3 + patch < 2_035_002) {
      t.skip(`${said.trim()} refuses nobody's checkout`);
      return;
    }
    const folder = installed("another", "0.9.0");
    const refused = await run(folder, ["--update"], { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1" });
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /^ {2}git: .*dubious ownership/m);
    assert.match(refused.said, /as the user who cloned them/);
    assert.deepEqual(state(folder), at("0.9.0"));
  });

  test("--update shows git's own words where the remote does not answer", async () => {
    const folder = installed("unanswered", "0.9.0");
    git(folder, "remote", "set-url", "origin", pathToFileURL(`${root}/nowhere`).href);
    const unanswered = await run(folder, ["--update"]);
    assert.equal(unanswered.status, 1, unanswered.said);
    assert.match(unanswered.said, /^ {2}git: .*nowhere/m);
    assert.match(unanswered.said, /git says why above/);
    assert.deepEqual(state(folder), at("0.9.0"));
    assert.deepEqual(asked(folder, "pull"), []);
  });

  test("--release to a release before 0.9.0 stops and names the guide, unless nothing is started", async () => {
    const folder = installed("before", "0.9.1");
    const refused = await run(folder, ["--release", "0.8.3"]);
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /0\.8\.3 is a release before 0\.9\.0/);
    // The board of the backup first, and the files that know it after.
    assert.match(refused.said, /restore\.sh --no-start .*install\.sh --release 0\.8\.3 --no-start/);
    assert.match(refused.said, /upgrading\.md, "Moving back"/);
    assert.deepEqual(state(folder), at("0.9.1"));
    assert.deepEqual(asked(folder, "pull"), []);
    const moved = await run(folder, ["--release", "0.8.3", "--no-start"]);
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.8.3"));
    assert.deepEqual(started(folder), []);
  });

  test("where the console does not start, the script says that it is stopped, that nothing kept was removed, where the reason is and the two ways on", async () => {
    const folder = installed("failing", "0.9.0");
    const failed = await run(folder, ["--release", "0.9.1"], { RIG_UP_FAILS: "1" });
    assert.equal(failed.status, 1, failed.said);
    const told = from(failed.said, "install: the console did not start, and is stopped.");
    assert.match(told[1], /Nothing that was kept was removed/);
    assert.match(told.join("\n"), /docker compose logs migrate api/);
    assert.match(told.join("\n"), /run this again:\n {4}\S*install\.sh\n/);
    assert.match(told.at(-1), /^ {4}\S*install\.sh --release 0\.9\.0$/);
    // A run that moved nothing knows no release to name, and says where the way back is written.
    const again = await run(folder, [], { RIG_UP_FAILS: "1" });
    assert.equal(again.status, 1, again.said);
    const second = from(again.said, "install: the console did not start, and is stopped.");
    assert.match(second.join("\n"), /upgrading\.md, "Moving back"/);
    assert.equal(second.at(-1), "    ./install.sh --release <its version>");
    // Where compose ended badly and a console still runs, it is not called stopped.
    const half = await run(folder, [], { RIG_UP_FAILS: "1", RIG_STILL_RUNS: "1" });
    assert.equal(half.status, 1, half.said);
    assert.doesNotMatch(half.said, /is stopped/);
    assert.match(from(half.said, "install: the console did not start")[0], /may still run here/);
    // A console that was started and does not answer is said with the same ways on.
    const silent = await run(folder, [], { ...quick, RIG_HEALTH: "starting" });
    assert.equal(silent.status, 1, silent.said);
    const waited = from(silent.said, "install: the console was started and did not become ready");
    assert.match(waited[1], /Nothing that was kept was removed/);
    assert.equal(waited.at(-1), "    ./install.sh --release <its version>");
  });

  test("where one of the two images is the installation's own, the way back names the image of before too", async () => {
    const one = "registry.example.test/ours:1";
    const two = "registry.example.test/ours:2";
    const failing = { RIG_UP_FAILS: "1" };
    const wayBack = (said) => {
      const told = from(said, "install: the console did not start, and is stopped.");
      return told.slice(-2).map((line) => line.trim().replace(/^\S*install\.sh/, "install.sh"));
    };
    const digest = (ref) => new RegExp(`^${ref.replaceAll(".", "\\.")}@sha256:[0-9a-f]{64}$`);
    // The files moved and so did the image: both go back, by one line that starts what ran before.
    const folder = installed("ourfail", "0.9.0", one);
    const failed = await run(folder, ["--update", "--image", two], failing);
    assert.equal(failed.status, 1, failed.said);
    assert.deepEqual(wayBack(failed.said), [
      "Or go back to 0.9.0 and the image that ran before:",
      `install.sh --release 0.9.0 --image ${one}`,
    ]);
    const back = await run(folder, ["--release", "0.9.0", "--image", one]);
    assert.equal(back.status, 0, back.said);
    assert.deepEqual(state(folder), at("0.9.0", one));
    // The image alone was another: the files stay.
    const same = await run(folder, ["--image", two], failing);
    const [said, line] = wayBack(same.said);
    assert.equal(said, "Or go back to the image that ran before:");
    assert.match(line.replace("install.sh --image ", ""), digest(one));
    // Run once more, the settings name what did not start: its name leads back to nothing.
    const again = await run(folder, [], failing);
    assert.equal(wayBack(again.said)[1], "install.sh --image <the image that ran before>");
    // From an image of the releases to one of its own, the release's image is named.
    const first = installed("ourfirst", "0.9.0");
    const taken = await run(first, ["--image", one], failing);
    assert.equal(wayBack(taken.said)[1], `install.sh --image ${REGISTRY}:0.9.0`);
    // An image of its own made of a release before 0.9.0 waits for the backup, as that release does.
    const old = installed("ourold", "0.8.3", one);
    const crossed = await run(old, ["--release", "0.9.0", "--image", two], failing);
    const told = from(crossed.said, "install: the console did not start, and is stopped.");
    assert.match(
      told.at(-2),
      new RegExp(`install\\.sh --release 0\\.8\\.3 --image ${one} --no-start$`),
    );
    // One built from the checkout is built again.
    const built = installed("ourbuilt", "0.9.0", "skillcdn-console");
    writeFileSync(`${built}/package.json`, "{}\n");
    writeFileSync(`${built}/deploy/Dockerfile`, "FROM scratch\n");
    const unbuilt = await run(built, ["--build"], failing);
    assert.equal(wayBack(unbuilt.said)[1], "install.sh --release <its version> --build");
  });

  test("a first installation that fails is told how to try again, and of no way back to what never ran", async () => {
    const never = { RIG_NO_CONSOLE: "1", RIG_UP_FAILS: "1" };
    const folder = installed("never", "0.9.0", null);
    const settings = () => readFileSync(`${folder}/deploy/.env`, "utf8");
    const told = (said) => {
      const lines = from(said, "install: the console did not start, and is stopped.");
      assert.match(lines.at(-2), /Nothing has run here before, so there is nothing to go back to/);
      assert.doesNotMatch(lines.join("\n"), /go back to (the|0)|--release|two ways/);
      return lines.at(-1);
    };
    const failed = await run(folder, [], never);
    assert.equal(failed.status, 1, failed.said);
    assert.equal(told(failed.said), "    ./install.sh");
    // The settings name an image from then on, and there is a container: still nothing ran.
    const again = await run(folder, [], { RIG_UP_FAILS: "1", RIG_HEALTH: "unhealthy" });
    assert.equal(told(again.said), "    ./install.sh");
    assert.match(settings(), /^# Nothing has run here yet/m);
    // Once it was ready it ran, and a run that fails later has something to go back to.
    const ready = await run(folder, []);
    assert.equal(ready.status, 0, ready.said);
    assert.doesNotMatch(settings(), /Nothing has run here yet/);
    const later = await run(folder, [], { RIG_UP_FAILS: "1" });
    assert.match(later.said, /Or go back to the release that ran before/);
    // Nor is a console somebody started without the script taken for none.
    const unstarted = installed("byhandstart", "0.9.0", null);
    const written = await run(unstarted, ["--no-start"], { RIG_NO_CONSOLE: "1" });
    assert.equal(written.status, 0, written.said);
    const moved = await run(unstarted, ["--update"], { RIG_UP_FAILS: "1" });
    assert.match(from(moved.said, "install: the console did")[0], /./);
    assert.match(moved.said, /install\.sh --release 0\.9\.0$/m);
  });

  test("an installation without internet that does not start is told the same, by its bundles", async () => {
    const folder = installed("offline", "0.9.1");
    const deploy = `${folder}/deploy`;
    writeFileSync(`${deploy}/VERSION`, `version=0.9.1\nimage=${REGISTRY}:0.9.1\n`);
    const digest = createHash("sha256")
      .update(readFileSync(`${deploy}/VERSION`))
      .digest("hex");
    writeFileSync(`${deploy}/SHA256SUMS`, `${digest}  ./${basename(`${deploy}/VERSION`)}\n`);
    const failed = await run(folder, ["--offline"], { RIG_UP_FAILS: "1" });
    assert.equal(failed.status, 1, failed.said);
    const told = from(failed.said, "install: the console did not start, and is stopped.");
    assert.equal(told.at(-2), "    ./install.sh --offline");
    assert.match(told.at(-1), /put the files of its bundle over these, and run the same/);
    assert.deepEqual(asked(folder, "pull"), []);
  });

  test("where the release that ran is one before 0.9.0, the way back it names starts nothing", async () => {
    // Files of 0.9.0 over an installation of 0.8.3, as its one move by hand leaves them.
    const folder = installed("first", "0.9.0", `${REGISTRY}:0.8.3`);
    const failed = await run(folder, [], { RIG_UP_FAILS: "1" });
    assert.equal(failed.status, 1, failed.said);
    const told = from(failed.said, "install: the console did not start, and is stopped.");
    assert.match(told.join("\n"), /0\.8\.3, which ran before\. It is a release before 0\.9\.0/);
    assert.match(told.join("\n"), /upgrading\.md, "Moving back"/);
    assert.deepEqual(told.slice(-3, -1), [
      "    ./restore.sh --no-start <the folder of the backup>",
      "    ./install.sh --release 0.8.3 --no-start",
    ]);
    assert.match(told.at(-1), /^ {4}\(cd \S+ && docker compose up -d\)$/);
  });

  test("a checkout of a branch moves like one of a tag: what the remote's branch holds is not the operator's", async () => {
    const folder = installed("branch", null, `${REGISTRY}:0.10.0`);
    assert.equal(git(folder, "rev-parse", "--abbrev-ref", "HEAD").trim(), "main");
    assert.equal(git(folder, "log", "-1", "--format=%s").trim(), "work since the last release");
    const moved = await run(folder, ["--release", "0.9.2"]);
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.9.2"));
  });

  test("a shallow clone of a tag moves like any checkout, and stays shallow", async () => {
    const folder = installed("shallow", "0.9.0", `${REGISTRY}:0.9.0`, { shallow: true });
    const moved = await run(folder, ["--update"]);
    assert.equal(moved.status, 0, moved.said);
    assert.deepEqual(state(folder), at("0.9.2"));
    assert.equal(git(folder, "rev-parse", "--is-shallow-repository").trim(), "true");
    assert.equal(git(folder, "rev-list", "--count", "HEAD").trim(), "1");
  });
});

describe("install.sh, beside another installation on the host", { concurrency: 8, skip }, () => {
  const NAME = "skillcdn-console";
  const settingsOf = (folder) => readFileSync(`${folder}/deploy/.env`, "utf8");
  /** What the script refused with, after nothing was written, pulled or started. */
  async function refused(folder, args, more) {
    const had = existsSync(`${folder}/deploy/.env`) ? settingsOf(folder) : null;
    const stopped = await run(folder, args, { RIG_TAKEN: NAME, ...more });
    assert.equal(stopped.status, 1, stopped.said);
    assert.equal(existsSync(`${folder}/deploy/.env`) ? settingsOf(folder) : null, had);
    for (const what of ["pull", "build", "load", "run", "compose"]) {
      const calls = asked(folder, what).filter(
        (line) => !/^docker compose (version|config --format json postgres)$/.test(line),
      );
      assert.deepEqual(calls, [], what);
    }
    return stopped.said.trim().split("\n");
  }

  test("a first run in a second folder stops, names the folder that has the console and says the three ways on", async () => {
    const other = `${installed("taken by", "0.9.0")}/deploy`;
    const folder = installed("second", "0.9.0", null);
    const said = await refused(folder, ["--port", "8080", "--packs", "/srv/our packs"], {
      RIG_FOLDER: other,
      RIG_DATABASE: "refuses",
    });
    assert.equal(
      said[0],
      `install: docker has a console called ${NAME} on this host already, and it is another folder's: ${other}`,
    );
    assert.match(said[1], /^ {2}Nothing was changed\./);
    // Each is a line to run as it is printed: the folder's own script, by a path with a space.
    assert.deepEqual(
      said.filter((line) => line.startsWith("    ")),
      [
        `    bash ${other.replaceAll(" ", "\\ ")}/install.sh`,
        "    ./install.sh --packs /srv/our\\ packs --name console-2 --port 11299",
        `    docker compose -p ${NAME} down -v`,
      ],
    );
    assert.match(said.at(-2), /deletes its containers and its database/);
  });

  test("it stops the same where that folder is gone, where its containers are, and where this one has settings of its own", async () => {
    // The containers alone, their folder gone: deleted, or this one, moved, with a password only
    // its operator knows. It asks for that, and prints no way to delete what may be their board.
    const lost = [
      /^install: .*, made in \S+\/deleted\/deploy, where none is found now: it may be this one, moved/,
      /^ {2}To go on with that one, say the password of its database: .*POSTGRES_PASSWORD/,
      /^ {4}\.\/install\.sh --name console-2 --port 11299$/,
    ];
    const deleted = { RIG_FOLDER: `${root}/deleted/deploy` };
    const gone = await refused(installed("gone", "0.9.0", null), [], deleted);
    // The volume alone, after the containers were taken away: its password is nowhere here.
    const volume = await refused(installed("volume", "0.9.0", null), []);
    assert.match(volume[0], new RegExp(`the database of a console called ${NAME} .*postgres-data`));
    assert.match(volume[0], /this folder has no settings: its password, .* is in neither/);
    // A password that does not open it may be mistyped.
    const mistyped = await refused(installed("mistyped", "0.9.0", null), [], {
      ...deleted,
      POSTGRES_PASSWORD: "by-hnad",
      RIG_OPENS_WITH: "by-hand",
    });
    for (const [said, ways] of [
      [gone, lost],
      [volume, lost.slice(1)],
      [mistyped, lost],
    ]) {
      for (const way of ways) {
        assert.equal(said.filter((line) => way.test(line)).length, 1, `${way}\n${said.join("\n")}`);
      }
      assert.doesNotMatch(said.join("\n"), /down -v|give that one up|deleted\/deploy\/install/);
    }
    // Settings that were written for another database open this one as little.
    const settled = await refused(installed("settled", "0.9.0"), [], {
      RIG_FOLDER: `${installed("its folder", "0.9.0")}/deploy`,
      RIG_DATABASE: "refuses",
    });
    assert.match(settled[0], /another folder's/);
    // Nor are files moved for a console that would not be started.
    const moving = installed("moving", "0.9.0");
    await refused(moving, ["--update"], {
      RIG_FOLDER: `${root}/deleted/deploy`,
      RIG_DATABASE: "refuses",
    });
    assert.deepEqual(state(moving), at("0.9.0"));
  });

  test("an installation goes on where docker knows it by the folder it was in before, and takes its place back from another", async () => {
    // Its settings open the database, whatever folder the containers were last made from.
    const moved = installed("moved", "0.9.0");
    const went = await run(moved, [], {
      RIG_TAKEN: NAME,
      RIG_FOLDER: `${root}/where it was/deploy`,
      RIG_DATABASE: "opens",
    });
    assert.equal(went.status, 0, went.said);
    // Stopped, the database cannot be asked: the password its container was made with says it.
    const stopped = installed("stopped", "0.9.0");
    const started = await run(stopped, [], {
      RIG_TAKEN: NAME,
      RIG_FOLDER: `${root}/where it was/deploy`,
      RIG_PASSWORD: "rig",
    });
    assert.equal(started.status, 0, started.said);
    // Taken down, all that is left is the volume, and the settings are here.
    const down = installed("down", "0.9.0");
    const up = await run(down, [], { RIG_TAKEN: NAME });
    assert.equal(up.status, 0, up.said);
    // The password is no argument, which every user of the host could read.
    assert.deepEqual(
      logged(moved).filter((line) => line.includes("rig ") || line.endsWith("rig")),
      [],
    );
  });

  test("--name makes a second console beside it, kept in the settings and told to compose from the first call", async () => {
    const taken = { RIG_TAKEN: NAME, RIG_FOLDER: `${root}/first/deploy`, RIG_DATABASE: "refuses" };
    const folder = installed("beside", "0.9.0", null);
    const made = await run(folder, ["--name", "console-2", "--port", "11299"], taken);
    assert.equal(made.status, 0, made.said);
    assert.match(settingsOf(folder), /^COMPOSE_PROJECT_NAME=console-2$/m);
    assert.match(made.said, /running at http:\/\/127\.0\.0\.1:11299/);
    assert.match(logged(folder).find((line) => line.startsWith("UP ")) ?? "", / as console-2$/);
    // It is asked for once: the settings hold it from then on.
    const again = await run(folder, [], taken);
    assert.equal(again.status, 0, again.said);
    assert.match(settingsOf(folder), /^COMPOSE_PROJECT_NAME=console-2$/m);
    // And an installation that ran keeps the name its database is under.
    const renamed = await run(folder, ["--name", "console-3"], {
      ...taken,
      RIG_TAKEN: "console-2",
      RIG_DATABASE: "opens",
    });
    assert.equal(renamed.status, 1, renamed.said);
    assert.match(renamed.said, /is called console-2, and keeps that name/);
    assert.match(settingsOf(folder), /^COMPOSE_PROJECT_NAME=console-2$/m);
    assert.equal(started(folder).length, 2);
  });

  /** An installation with restore.sh and a backup beside its script. */
  function restoring(name, image) {
    const folder = installed(name, "0.9.0", image);
    copyFileSync(join(SCRIPT, "../restore.sh"), `${folder}/deploy/restore.sh`);
    mkdirSync(`${folder}/deploy/backup`);
    for (const file of ["console-backup.dump", "console-backup-roles.sql"]) {
      writeFileSync(`${folder}/deploy/backup/${file}`, "rows\n");
    }
    return folder;
  }

  test("a restore is made on no other folder's board, and is told of no way to give a board up", async () => {
    const first = `${restoring("first of two")}/deploy`;
    const folder = restoring("restoring");
    const stopped = await shell(folder, ["./restore.sh", "backup"], {
      RIG_TAKEN: NAME,
      RIG_FOLDER: first,
      RIG_DATABASE: "refuses",
    });
    assert.equal(stopped.status, 1, stopped.said);
    assert.match(stopped.said, /^install: docker has a console called skillcdn-console/);
    assert.match(stopped.said, /^restore: nothing was changed$/m);
    // The way to a second console installs one: it is no line that only looks, as this asked.
    assert.deepEqual(
      stopped.said.split("\n").filter((line) => line.startsWith("    ")),
      [
        `    bash ${first.replaceAll(" ", "\\ ")}/restore.sh`,
        `    ${/\S*install\.sh(?= --name)/.exec(stopped.said)?.[0]} --name console-2 --port 11299`,
      ],
    );
    assert.doesNotMatch(stopped.said, /down -v|give that one up|deletes/);
    // The one call to its database is the one that was refused.
    assert.deepEqual(
      asked(folder, "").filter((line) => /^docker (compose (?!version|config)|exec -i)/.test(line)),
      [],
    );
  });

  test("an installation made by hand is its folder's own: its password is the shell's, before the file's", async () => {
    const password = "by-hand";
    // As README.md makes one: no settings but what signing in needs, or none at all, and the
    // password exported. Its folder is where docker knows it, or was moved since.
    for (const [name, where] of [
      ["by hand", "by hand"],
      ["by hand moved", "elsewhere"],
    ]) {
      const folder = restoring(name, null);
      const its = {
        RIG_TAKEN: NAME,
        RIG_FOLDER: `${root}/${where}/deploy`,
        RIG_OPENS_WITH: password,
        POSTGRES_PASSWORD: password,
      };
      const restored = await shell(folder, ["./restore.sh", "backup"], its);
      assert.doesNotMatch(restored.said, /^install:/m);
      assert.equal(asked(folder, "compose ps").length > 0, true, "the restore went on");
      // And the script takes it over with the password its database has.
      const taken = await run(folder, [], its);
      assert.equal(taken.status, 0, taken.said);
      assert.match(settingsOf(folder), /^POSTGRES_PASSWORD=by-hand$/m);
    }
    // The shell's goes before the file's, both ways.
    const both = installed("both", "0.9.0");
    const another = { RIG_TAKEN: NAME, RIG_FOLDER: `${root}/elsewhere/deploy` };
    const shells = { ...another, POSTGRES_PASSWORD: password };
    assert.equal((await run(both, ["--whose"], { ...shells, RIG_OPENS_WITH: password })).status, 0);
    assert.equal((await run(both, ["--whose"], { ...shells, RIG_OPENS_WITH: "rig" })).status, 1);
  });

  test("the password of the settings is read as compose reads it", async () => {
    const folder = installed("read", "0.9.0");
    for (const [line, password] of [
      ['POSTGRES_PASSWORD="quoted"', "quoted"],
      ["POSTGRES_PASSWORD='quoted'", "quoted"],
      ["POSTGRES_PASSWORD=bare # and why", "bare"],
      ["export POSTGRES_PASSWORD=bare", "bare"],
      ["POSTGRES_PASSWORD = bare", "bare"],
      ["POSTGRES_PASSWORD='a$b&c'", "a$b&c"],
    ]) {
      writeFileSync(`${folder}/deploy/.env`, `${line}\nCONSOLE_IMAGE=${REGISTRY}:0.9.0\n`);
      const looked = await run(folder, ["--whose"], {
        RIG_TAKEN: NAME,
        RIG_FOLDER: `${root}/elsewhere/deploy`,
        RIG_OPENS_WITH: password,
      });
      assert.deepEqual(looked, { status: 0, said: "" }, line);
    }
  });

  test("where the password cannot be told, the containers of this folder are its own, and stop nothing", async () => {
    // Another shell than the one it was made in: nothing here knows the password.
    const folder = restoring("another shell", null);
    const its = { RIG_TAKEN: NAME, RIG_FOLDER: `${folder}/deploy`, RIG_PASSWORD: "by-hand" };
    assert.deepEqual(await run(folder, ["--whose"], its), { status: 0, said: "" });
    // It keeps the name its database is under, though no run of the script wrote its settings.
    const renamed = await run(folder, ["--name", "console-2"], its);
    assert.equal(renamed.status, 1, renamed.said);
    assert.match(renamed.said, /is called skillcdn-console, and keeps that name/);
    // And a first settings file takes the password its database was made with.
    const taken = await run(folder, [], its);
    assert.equal(taken.status, 0, taken.said);
    assert.match(settingsOf(folder), /^POSTGRES_PASSWORD=by-hand$/m);
    // Refused, as where a password was changed by hand, it is no other folder's all the same.
    const refusing = { ...its, RIG_DATABASE: "refuses" };
    assert.deepEqual(await run(folder, ["--whose"], refusing), { status: 0, said: "" });
    // The volume alone: whose it is cannot be told, and a restore goes on to ask compose.
    const volume = restoring("volume alone", null);
    assert.deepEqual(await run(volume, ["--whose"], { RIG_TAKEN: NAME }), { status: 0, said: "" });
  });

  test("the second console it offers has a name and a port that are free", async () => {
    const way = (said) => said.find((line) => line.includes("--name"));
    const taken = {
      RIG_TAKEN: `${NAME} console-2`,
      RIG_FOLDER: `${root}/first/deploy`,
      RIG_DATABASE: "refuses",
    };
    // Typed as it was printed for the one before, it is not printed again.
    const third = installed("third", "0.9.0", null);
    const args = ["--name", "console-2", "--port", "11299"];
    assert.equal(
      way(await refused(third, args, taken)),
      "    ./install.sh --name console-3 --port 11399",
    );
    // A name that is free is no use where its port is not.
    assert.equal(
      way(await refused(third, [], { ...taken, RIG_PORTS: "11399" })),
      "    ./install.sh --name console-4 --port 11499",
    );
  });

  test("--name takes what compose takes for a name", async () => {
    const folder = installed("misnamed", "0.9.0", null);
    for (const name of ["Console", "-two", "two consoles", "a/b"]) {
      const said = await run(folder, ["--name", name]);
      assert.equal(said.status, 1, said.said);
      assert.match(said.said, /^install: --name is lowercase letters/);
    }
    assert.deepEqual(asked(folder, ""), []);
  });
});
