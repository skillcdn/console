// The two checks that hold a release to the last one, run as `pnpm check` and the step that
// versions a release run them: scripts/check-version-line.mjs and scripts/check-rest-compat.mjs,
// each as a process of its own over a small folder. Their rules are tested one by one beside
// them, as functions; here it is that the scripts ask each of them, and end as they say. Run
// with Node's own runner, as part of `pnpm check`; needs no build, since the folder brings an
// invented package.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const LINE = join(HERE, "check-version-line.mjs");
const REST = join(HERE, "check-rest-compat.mjs");

const IMAGE = "apps/console/surface/image.txt";
const RUNNER = "packages/console/surface/runner.txt";
const COMPAT = "packages/console/src/compat.ts";
const SCHEMAS = "packages/console/dist/schemas.js";
const PACKAGE = "packages/console/package.json";
const LOCKFILE = "pnpm-lock.yaml";
const TAKEN = "scripts/taken-away.json";
const WIDENED = "scripts/surface-widened.json";
const GAINS = "scripts/rest-gains.json";
const BASELINE = "scripts/surface-baseline.json";
const SNAPSHOT = "scripts/rest-schemas.snapshot.json";

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const changeset = (bump, words) => `---\n"@skillcdn/console": ${bump}\n---\n\n${words}\n`;
/** The manifests and the lockfile on a line of SkillCDN, with the package at a version of its own. */
const on = (line, version) => ({
  "package.json": json({ devDependencies: { "@skillcdn/cli": `^${line}.0` } }),
  "apps/console/package.json": json({ dependencies: { "@skillcdn/console": "workspace:*" } }),
  [PACKAGE]: json({ version, type: "module", dependencies: { "@skillcdn/core": `^${line}.0` } }),
  [LOCKFILE]: `packages:\n\n  '@skillcdn/cli@${line}.1':\n\n  '@skillcdn/core@${line}.1':\n`,
});
const compat = (client, command = client) =>
  `export const LINES_TOGETHER_FROM = "0.9.0";\nexport const CLIENT_POLICY: ClientPolicy = { atLeast: "${client}" };\nexport const CONSOLE_AT_LEAST = "${command}";\n`;
/** The built schemas of an invented package: what a task is answered as, and what is sent of one, each as the JSON Schema the real ones are written as. */
const schemas = (task, input) => {
  const object = (properties, required) => ({
    type: "object",
    properties,
    required,
    additionalProperties: false,
  });
  const built = {
    restTaskSchema: object(task, Object.keys(task)),
    restTaskInputSchema: object(input, ["title"]),
  };
  return Object.entries(built)
    .map(([name, said]) => `export const ${name} = { _zod: {}, said: ${JSON.stringify(said)} };\n`)
    .join("");
};
const TASK = { id: { type: "string" }, state: { type: "string", enum: ["open", "done"] } };
const INPUT = { title: { type: "string", maxLength: 100 } };

/** A repository as the release 0.9.4 left it, its baseline not taken yet, with a patch pending. */
const RELEASED = {
  ...on("0.9", "0.9.4"),
  "packages/console/CHANGELOG.md":
    "# Changelog\n\n## 0.9.4\n\n- abcdef1: Deprecated: `trace` goes in 0.10.0.\n\n## 0.9.0\n\n- abcdef2: The line.\n",
  [COMPAT]: compat("0.9.0"),
  "packages/console/dist/compat.js":
    'export const CLIENT_POLICY = { atLeast: "0.9.0" };\nexport const CONSOLE_AT_LEAST = "0.9.0";\n',
  [SCHEMAS]: schemas(TASK, INPUT),
  "packages/console/node_modules/zod/package.json": json({ name: "zod", type: "module" }),
  "packages/console/node_modules/zod/index.js":
    "export const z = { toJSONSchema: ({ said }) => said };\n",
  [IMAGE]: '# The image.\n\nLOG_LEVEL\nLOG_LEVEL = "info"\nLOG_LEVEL = "trace"\nPORT\n',
  [RUNNER]: "# The runner.\n\nrunner.json jobs\nrunner.json jobs at most 10 entries\n",
  ".changeset/README.md": "Breaking: an example, which is none.\n",
  ".changeset/more.md": changeset("patch", "A page shows more."),
  [BASELINE]: json({ from: "0.9.0" }),
  [WIDENED]: "{}\n",
  [TAKEN]: "{}\n",
  [GAINS]: "{}\n",
};

const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});
function newFolder() {
  const folder = mkdtempSync(join(tmpdir(), "release-checks-"));
  folders.push(folder);
  return folder;
}

function write(folder, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

/** A script run in a folder: how it ended, and all it said. */
function run(folder, script, ...args) {
  return new Promise((resolve, reject) => {
    const ran = spawn(process.execPath, [script, ...args], { cwd: folder });
    let said = "";
    for (const stream of [ran.stdout, ran.stderr]) {
      stream.setEncoding("utf8").on("data", (text) => {
        said += text;
      });
    }
    ran.on("error", reject);
    ran.on("close", (status) => resolve({ status, said }));
  });
}

/** The folder as the step that versions a release leaves it, with what it said. */
async function released(files = {}) {
  const folder = newFolder();
  write(folder, { ...RELEASED, ...files });
  const rest = await run(folder, REST, "--record");
  const line = await run(folder, LINE, "--record");
  return { folder, rest, line };
}
const { folder: base, rest: recordedRest, line: recordedLine } = await released();
const read = (folder, path) => readFileSync(join(folder, path), "utf8");
const KEPT = Object.fromEntries(
  [...Object.keys(RELEASED), SNAPSHOT].map((path) => [path, read(base, path)]),
);

/** A script over the released folder with some files changed, in a copy of its own. */
function over(script, files, ...args) {
  const folder = newFolder();
  cpSync(base, folder, { recursive: true });
  write(folder, files);
  return run(folder, script, ...args);
}
const passes = async (script, files, words) => {
  const { status, said } = await over(script, files);
  assert.equal(status, 0, said);
  for (const word of words) assert.match(said, word);
};
const refuses = async (script, files, ...words) => {
  const { status, said } = await over(script, files);
  assert.equal(status, 1, said);
  for (const word of words) assert.match(said, word);
};

describe("the check of the version line, as it is run", { concurrency: 4 }, () => {
  it("records a release once a version, and holds nothing gone right after", async () => {
    assert.equal(recordedLine.status, 0, recordedLine.said);
    const baseline = JSON.parse(read(base, BASELINE));
    assert.equal(baseline.version, "0.9.4");
    assert.deepEqual(baseline.floors, {
      "CLIENT_POLICY.atLeast": "0.9.0",
      CONSOLE_AT_LEAST: "0.9.0",
    });
    assert.deepEqual(Object.keys(baseline.records), [RUNNER, IMAGE]);
    await passes(LINE, {}, [/the records hold all that 0\.9\.4 was released with/]);

    // Again with nothing changed is the same step again; with something changed it would take it for released.
    assert.equal((await over(LINE, {}, "--record")).status, 0);
    const again = await over(LINE, { [IMAGE]: "PORT\n" }, "--record");
    assert.equal(again.status, 1);
    assert.match(again.said, /it is written once a version/);
  });

  it("empties the lists of what a release answered for", async () => {
    const { folder } = await released({
      [TAKEN]: json({ "why.md": ["PORT"] }),
      [WIDENED]: json({ PORT: "HOST takes it." }),
      [GAINS]: json({ "restTaskInputSchema.x": "Nobody sends it." }),
    });
    for (const path of [TAKEN, WIDENED, GAINS]) assert.equal(read(folder, path), "{}\n", path);
  });

  it("asks each of its rules", async () => {
    const next = { ...on("0.10", "0.9.4"), ".changeset/line.md": changeset("minor", "A line.") };
    await passes(LINE, next, [/adopting it: a minor changeset is pending/]);
    // What is wrong is said all at once, so that one run asks about several of the rules.
    await refuses(
      LINE,
      {
        "package.json": json({ devDependencies: { "@skillcdn/cli": "^0.10.0" } }),
        [LOCKFILE]: "  '@skillcdn/cli@0.9.1':\n  '@skillcdn/core@0.9.2':\n",
        [COMPAT]: compat("0.9.0").replace("LINES_TOGETHER_FROM", "TOGETHER"),
        "packages/console/CHANGELOG.md": "## 0.9.0\n",
        ".changeset/b.md": changeset("patch", "Breaking: gone.\n\n**Security**: a mend."),
      },
      /more than one line of SkillCDN/,
      /to more than one version/,
      /LINES_TOGETHER_FROM is not named/,
      /is 0\.9\.4, which .*CHANGELOG\.md does not name as a release/,
      /b\.md says `Breaking:`, and the release being made is a patch/,
      /begins with "security" and is not the mark/,
    );
    await refuses(
      LINE,
      {
        [LOCKFILE]: "  '@skillcdn/core@0.8.2':\n",
        [PACKAGE]: KEPT[PACKAGE].replace("0.9.4", "0.9.5"),
        [COMPAT]: compat("0.9.3"),
        ".changeset/line.md": changeset("minor", "A page."),
      },
      /to 0\.8\.2 \(line 0\.8\)/,
      /which is the package's own/,
      /holds the records of 0\.9\.4/,
      /atLeast is raised to 0\.9\.3/,
    );
    await refuses(LINE, { ...next, ...on("0.11", "0.9.4") }, /a line is adopted in order/);
    await refuses(
      LINE,
      { ...next, ".changeset/b.md": changeset("patch", "Breaking: gone.") },
      /names no release that announced it/,
    );
    await refuses(
      LINE,
      { "package.json": "{}", [PACKAGE]: json({ version: "0.9.4" }) },
      /no manifest declares a @skillcdn\//,
    );
  });

  it("refuses a line that is gone, narrowed or asked for, and passes the one that takes all it took", async () => {
    const { [IMAGE]: image, [RUNNER]: runner } = KEPT;
    await refuses(
      LINE,
      { [IMAGE]: image.replace("PORT\n", "") },
      /image\.txt no longer holds a line/,
    );
    await refuses(
      LINE,
      { [IMAGE]: `${image}REGION (required)\n` },
      /asks for more than 0\.9\.4 did/,
    );
    await refuses(
      LINE,
      { [RUNNER]: runner.replace("10", "5") },
      /"runner\.json jobs at most 10 entries"/,
    );
    await passes(LINE, { [RUNNER]: runner.replace("10", "20") }, [
      /hold what 0\.9\.4 was released with, 1 line of it in a form that takes all it took/,
    ]);
    const renamed = { [IMAGE]: image.replace("PORT\n", "HTTP_PORT\n") };
    await passes(LINE, { ...renamed, [WIDENED]: json({ PORT: "HTTP_PORT reads it too." }) }, [
      /1 line of it in a form that takes all it took/,
    ]);
    await refuses(
      LINE,
      { [WIDENED]: json({ PORT: "HTTP_PORT reads it too." }) },
      /take the entry out/,
    );
  });

  it("lets a line go by its name alone, under a pending changeset whose mark lets it", async () => {
    const gone = { [IMAGE]: KEPT[IMAGE].replace('LOG_LEVEL = "trace"\n', "") };
    const why = (words) => ({ ".changeset/why.md": changeset("patch", words) });
    const security = why("Security: a log no longer holds what was asked.");
    const named = { [TAKEN]: json({ "why.md": ['LOG_LEVEL = "trace"'] }) };
    // A mark alone lets nothing go, whatever it is about.
    await refuses(
      LINE,
      { ...gone, ...security },
      /"LOG_LEVEL = \\"trace\\""/,
      /scripts\/taken-away\.json/,
    );
    await passes(LINE, { ...gone, ...security, ...named }, [
      /but for 1 line that goes with why\.md:\n {2}- LOG_LEVEL = "trace"\n/,
    ]);
    // Named, and still there; under what is not pending; and under what says no such thing.
    await refuses(LINE, { ...security, ...named }, /names `LOG_LEVEL = "trace"`, and no such line/);
    await refuses(LINE, { ...gone, ...named }, /names why\.md, which is no pending changeset/);
    await refuses(
      LINE,
      { ...gone, ...why("A log says less."), ...named },
      /why\.md begins none of/,
    );
    await refuses(
      LINE,
      { ...security, [TAKEN]: json({ "why.md": [] }) },
      /names no line under why\.md/,
    );
    // A line that asks for more goes by its name as well.
    const asks = { [IMAGE]: `${KEPT[IMAGE]}REGION (required)\n` };
    await refuses(LINE, { ...asks, ...security }, /asks for more/);
    await passes(
      LINE,
      { ...asks, ...security, [TAKEN]: json({ "why.md": ["REGION (required)"] }) },
      [/but for 1 line that goes with why\.md:\n {2}- REGION \(required\)\n/],
    );
  });

  it("raises a floor by the changeset that says so, and by no other", async () => {
    const raised = {
      ...on("0.9", "0.9.5"),
      "packages/console/CHANGELOG.md": `# Changelog\n\n## 0.9.5\n\n- abcdef3: More.\n\n${KEPT["packages/console/CHANGELOG.md"].split("\n").slice(2).join("\n")}`,
      [BASELINE]: json({ ...JSON.parse(KEPT[BASELINE]), version: "0.9.5" }),
      [COMPAT]: compat("0.9.4", "0.9.0"),
    };
    const why = (words) => ({ ".changeset/why.md": changeset("patch", words) });
    const security = "Security: a log no longer holds what was asked.";
    await refuses(
      LINE,
      { ...raised, ...why(security) },
      /CLIENT_POLICY\.atLeast is raised to 0\.9\.4, and 0\.9\.5 was released with 0\.9\.0/,
      /"The oldest command is 0\.9\.4\." \(docs\/agreement\/sharing-main\.md\)/,
    );
    const told = why(`${security} The oldest command is 0.9.4.`);
    await passes(LINE, { ...raised, ...told }, [/the console answers the command from 0\.9\.4/]);
    // With the floor put back, the entry left behind says what is not so.
    await refuses(
      LINE,
      { ...raised, [COMPAT]: compat("0.9.0", "0.9.0"), ...told },
      /why\.md says "The oldest command is 0\.9\.4\.", and CLIENT_POLICY\.atLeast is 0\.9\.0/,
    );
  });

  it("refuses a snapshot that is not the last release's, whatever is pending", async () => {
    const taken = { [SNAPSHOT]: json({ floors: {}, schemas: {} }) };
    await refuses(LINE, taken, /is not the one 0\.9\.4 was released with/);
    const security = changeset("patch", "Security: a mend.");
    await refuses(LINE, { ...taken, ".changeset/why.md": security }, /is not the one 0\.9\.4/);
  });

  it("holds nothing before the first release that keeps anything, and says so", async () => {
    const before = {
      ...on("0.8", "0.8.3"),
      [COMPAT]: compat("0.8.0"),
      [BASELINE]: json({ from: "0.9.0" }),
    };
    await passes(LINE, { ...before, [IMAGE]: "PORT\n" }, [
      /no release since 0\.9\.0 to hold the records to/,
    ]);
    await refuses(LINE, { ...before, [TAKEN]: json({ "more.md": ["PORT"] }) }, /leave it empty/);
    const recorded = await over(LINE, before, "--record");
    assert.equal(recorded.status, 0);
    assert.match(recorded.said, /no records to hold a release to yet/);
  });
});

describe("the check of the REST contract, as it is run", { concurrency: 4 }, () => {
  const without = { [SCHEMAS]: schemas({ id: TASK.id }, INPUT) };
  const line = "restTaskSchema.state: removed";
  const security = { ".changeset/why.md": changeset("patch", "Security: a state was shown.") };

  it("takes the snapshot with a release, and finds the schemas within it", async () => {
    assert.equal(recordedRest.status, 0, recordedRest.said);
    assert.deepEqual(Object.keys(JSON.parse(read(base, SNAPSHOT)).schemas), [
      "restTaskInputSchema",
      "restTaskSchema",
    ]);
    await passes(REST, {}, [/2 schemas, within the snapshot/]);
    await refuses(
      REST,
      { [SNAPSHOT]: json({ floors: {}, schemas: { restGoneSchema: {} } }) },
      /restGoneSchema: removed/,
    );
  });

  it("refuses what breaks the contract, and lets it go by its name alone", async () => {
    await refuses(REST, without, /restTaskSchema\.state: removed/, /scripts\/taken-away\.json/);
    await refuses(REST, { ...without, ...security }, /restTaskSchema\.state: removed/);
    await passes(REST, { ...without, ...security, [TAKEN]: json({ "why.md": [line] }) }, [
      /but for 1 change that goes with why\.md:\n {2}- restTaskSchema\.state: removed\n/,
    ]);
    // One field in every place it stands, by its end.
    await passes(
      REST,
      { ...without, ...security, [TAKEN]: json({ "why.md": ["*.state: removed"] }) },
      [/but for 1 change/],
    );
    await refuses(
      REST,
      { ...security, [TAKEN]: json({ "why.md": [line] }) },
      /names `restTaskSchema\.state: removed`, and nothing/,
    );
    // What is of a record is the other check's to ask about.
    await passes(REST, { ...security, [TAKEN]: json({ "why.md": ["PORT"] }) }, [
      /within the snapshot/,
    ]);
  });

  it("asks who sends what a request gained", async () => {
    const more = { [SCHEMAS]: schemas(TASK, { ...INPUT, mood: { type: "string" } }) };
    const gain =
      "restTaskInputSchema.mood: a key more, where a console of before refuses the keys it does not know";
    await refuses(
      REST,
      more,
      /restTaskInputSchema\.mood: a key more/,
      /scripts\/rest-gains\.json says so/,
    );
    await passes(
      REST,
      { ...more, [GAINS]: json({ [gain]: "The command, to a console of 0.9.5 or later." }) },
      [/1 thing\(s\) a request gained/],
    );
    await refuses(
      REST,
      { [GAINS]: json({ [gain]: "The command, to 0.9.5." }) },
      /take the entry out/,
    );
  });

  it("takes the snapshot by hand before the first release that keeps anything, and never after", async () => {
    for (const files of [{}, security]) {
      const { status, said } = await over(REST, files, "--write");
      assert.equal(status, 1, said);
      assert.match(said, /nobody by hand/);
    }
    const before = { [PACKAGE]: KEPT[PACKAGE].replace("0.9.4", "0.8.3") };
    assert.equal((await over(REST, before, "--write")).status, 1);
    const breaking = { ".changeset/b.md": changeset("patch", "Breaking: gone.") };
    assert.equal((await over(REST, { ...before, ...breaking }, "--write")).status, 0);
  });
});
