// Holds the installation's script (deploy/install.sh) to what it says of a move between
// releases (ADR-0345, deploy/upgrading.md): which release --update moves to, what it refuses
// and what it leaves as it was, and what it says where the console does not start. The script
// runs whole, under bash, against a remote of invented releases made here with git, and a
// docker that only writes down what it was asked: no container is started and nothing is
// pulled. Where no bash is found beside git, as on a Windows without Git Bash, nothing is tried.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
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
import { delimiter, join } from "node:path";
import process from "node:process";
import { after, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder } from "./git-env.mjs";

const SCRIPT = fileURLToPath(new URL("../deploy/install.sh", import.meta.url));
const REGISTRY = "ghcr.io/skillcdn/console";
const RELEASES = ["0.8.3", "0.9.0", "0.9.1", "0.9.2", "0.10.0"];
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
// container, the release its label names, as the images of the releases do.
const DOCKER = `#!/usr/bin/env bash
echo "docker $*" >>"$RIG_LOG"
version_of() {
  local ref=$1 tag
  case "$ref" in
    *@sha256:*) sed -n "s/^\${ref##*@} //p" "$RIG_IMAGES" 2>/dev/null | tail -n 1 ;;
    *:*) tag=\${ref##*:}; case "$tag" in *[!0-9.]*) echo "\${RIG_MEANS:-}" ;; *) echo "$tag" ;; esac ;;
  esac
}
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
    echo "UP $(sed -n 's/^CONSOLE_IMAGE=//p' .env | cut -d@ -f1) files $(sed -n 's/^  "version": "\\(.*\\)",$/\\1/p' ../packages/console/package.json) $(sed -n 5p compose.yaml)" >>"$RIG_LOG"
    [ -z "\${RIG_UP_FAILS:-}" ] || { echo "service \\"migrate\\" didn't complete successfully: exit 70" >&2; exit 1; } ;;
  "compose ps")
    case "$*" in
      *"--status running"*) { [ -n "\${RIG_UP_FAILS:-}" ] && [ -z "\${RIG_STILL_RUNS:-}" ]; } || echo abc ;;
      *) echo abc ;;
    esac ;;
  "inspect --format")
    case "$3" in
      *Health*) echo "\${RIG_HEALTH:-healthy}" ;;
      *) [ -n "\${RIG_NO_LABEL:-}" ] || echo "\${RIG_RUNS:-}" ;;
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

/** The remote: one commit and one tag a release, each with the script under test and files that say whose they are. */
function makeOrigin(name, releases) {
  const origin = `${root}/${name}`;
  mkdirSync(`${origin}/deploy`, { recursive: true });
  mkdirSync(`${origin}/packages/console`, { recursive: true });
  git(origin, "init", "--quiet", "--initial-branch", "main");
  copyFileSync(SCRIPT, `${origin}/deploy/install.sh`);
  writeFileSync(`${origin}/deploy/.gitignore`, ".env\npacks/\n");
  for (const version of releases) {
    writeFileSync(
      `${origin}/packages/console/package.json`,
      `{\n  "name": "@skillcdn/console",\n  "version": "${version}",\n  "private": true\n}\n`,
    );
    writeFileSync(
      `${origin}/deploy/compose.yaml`,
      `# compose of ${version}\nservices:\n  api: {}\nvolumes:\n  data: the release's\n`,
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
if (!skip) {
  mkdirSync(`${root}/bin`);
  writeFileSync(`${root}/bin/docker`, DOCKER);
  chmodSync(`${root}/bin/docker`, 0o755);
  // A wait that is over at once: the script asks twice whether the console is ready, and no time passes between.
  program("quick", "seq", "echo 1; echo 2");
  program("quick", "sleep", "exit 0");
  origin = makeOrigin("origin", RELEASES);
}
const quick = { PATH: `${root}/quick${delimiter}${env.PATH}` };

/**
 * An installation: a clone at a release's tag, with the settings a run of that release left, or
 * none where `image` is null. With no version, a clone of the branch, at the remote's last commit.
 */
function installed(name, version, image = `${REGISTRY}:${version}`, { shallow = false } = {}) {
  const folder = `${root}/${name}`;
  rmSync(folder, { recursive: true, force: true });
  if (shallow) {
    git(root, "clone", "--quiet", "--depth", "1", "--branch", tagOf(version), origin, folder);
  } else {
    git(root, "clone", "--quiet", origin, folder);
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
    const refused = await run(folder, ["--release", "0.9.1"]);
    const steps = refused.said
      .split("\n")
      .filter((line) => line.startsWith("  ") && !line.includes(short));
    assert.equal(steps.length, 5, refused.said);
    for (const step of steps) {
      const taken = await shell(folder, ["-c", step.trim()]);
      assert.equal(taken.status, 0, `${step}\n${taken.said}`);
    }
    assert.deepEqual(state(folder), {
      files: "0.9.1",
      image: `${REGISTRY}:0.9.1`,
      volume: "  data: the operator's",
    });
    // Nothing was started from the release's files alone: the one start had the operator's volume.
    assert.deepEqual(started(folder), [`UP ${REGISTRY}:0.9.1 files 0.9.1   data: the operator's`]);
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
    assert.doesNotMatch(refused.said, /cherry-pick/);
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

  test("--update shows git's own words where git refuses the checkout, or the remote does not answer", async () => {
    const folder = installed("another", "0.9.0");
    const refused = await run(folder, ["--update"], { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1" });
    assert.equal(refused.status, 1, refused.said);
    assert.match(refused.said, /^ {2}git: .*dubious ownership/m);
    assert.match(refused.said, /as the user who cloned them/);
    assert.deepEqual(state(folder), at("0.9.0"));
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
