// What the check of invisible characters refuses and what it lets stand. Every character under
// test is made from its number, so that this file holds none of them itself.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  allowedIn,
  findingsOf,
  nameFindingsOf,
  nameOf,
  shownName,
  unseenKind,
  // biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
} from "./check-text-safety.mjs";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder } from "./git-env.mjs";

const of = (...codePoints) => String.fromCodePoint(...codePoints);
const SCRIPT = fileURLToPath(new URL("./check-text-safety.mjs", import.meta.url));
/** What a git started for a scratch folder is given: nothing of the caller's git, nor the machine's. */
const SCRATCH = ofAScratchFolder();

/** git in a scratch folder, given nothing of the caller's git: the folder's own repository. */
const git = (root, ...argv) =>
  execFileSync("git", argv, { cwd: root, env: SCRATCH, stdio: "ignore" });
/**
 * The check itself, run as `pnpm check` runs it, in a folder of git's with these files in it,
 * none of them tracked until `before` adds them: its exit code and what it wrote. The folder is
 * removed whatever became of the run, a git that failed in the making among it.
 */
function checkOf(files, before = () => {}, environment = SCRATCH) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "text-safety-")));
  try {
    git(root, "init", "--quiet");
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
    before(root);
    return spawnSync(process.execPath, [SCRIPT], { cwd: root, env: environment, encoding: "utf8" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("lets stand what a reader sees", () => {
  const seen = [
    "plain words, a tab\tand the ends of lines\r\nof two kinds\n",
    "한국어 문장과 日本語, and accents: é ñ ü",
    // An emoji without a selector, a flag, a skin tone and a figure in a circle.
    of(0x1f6e0, 0x20, 0x1f4ad, 0x20, 0x1f1f0, 0x1f1f7, 0x20, 0x1f44d, 0x1f3fb, 0x20, 0x2460),
    // A combining accent and the keycap that encloses a figure are marks a reader sees.
    of(0x65, 0x0301, 0x20, 0x31, 0x20e3),
    // A selector written as its escape is six characters of ASCII.
    'const sign = "\\ufe0f";',
    // The spaces that are not the plain one are seen as a space.
    of(0x61, 0xa0, 0x62, 0x3000, 0x63),
  ];
  for (const text of seen) {
    assert.deepEqual(findingsOf(text), [], JSON.stringify(text));
  }
});

test("refuses every kind of character a reader does not see", () => {
  const unseen = [
    [0x00, "a control character"],
    [0x08, "a control character"],
    [0x1b, "a control character"],
    [0x7f, "a control character"],
    [0x85, "a control character"],
    [0x9f, "a control character"],
    [0xad, "a soft hyphen"],
    [0x034f, "a filler that shows nothing"],
    [0x061c, "a bidirectional control"],
    [0x115f, "a filler that shows nothing"],
    [0x1160, "a filler that shows nothing"],
    [0x17b4, "a filler that shows nothing"],
    [0x17b5, "a filler that shows nothing"],
    [0x180b, "a variation selector"],
    [0x180c, "a variation selector"],
    [0x180d, "a variation selector"],
    [0x180e, "a format character"],
    [0x180f, "a variation selector"],
    [0x200b, "a zero-width character"],
    [0x200c, "a zero-width character"],
    [0x200d, "a zero-width character"],
    [0x200e, "a bidirectional control"],
    [0x200f, "a bidirectional control"],
    [0x2028, "a line or paragraph separator"],
    [0x2029, "a line or paragraph separator"],
    [0x202a, "a bidirectional control"],
    [0x202e, "a bidirectional control"],
    [0x2060, "a zero-width character"],
    [0x2061, "a format character"],
    [0x2064, "a format character"],
    [0x2065, "a format character"],
    [0x2066, "a bidirectional control"],
    [0x2069, "a bidirectional control"],
    [0x206a, "a format character"],
    [0x206f, "a format character"],
    [0x2800, "a filler that shows nothing"],
    [0x3164, "a filler that shows nothing"],
    [0xfe00, "a variation selector"],
    [0xfe0e, "a variation selector"],
    [0xfe0f, "a variation selector"],
    [0xfeff, "a byte order mark"],
    [0xffa0, "a filler that shows nothing"],
    [0xfff0, "a character set aside to show nothing"],
    [0xfff8, "a character set aside to show nothing"],
    [0xfff9, "a format character"],
    [0xfffb, "a format character"],
    [0xfffd, "what bytes that are no UTF-8 are read as"],
    [0x110bd, "a format character"],
    [0x1bca0, "a format character"],
    [0x1d173, "a format character"],
    [0xe0001, "a tag character"],
    [0xe0041, "a tag character"],
    [0xe007f, "a tag character"],
    [0xe0080, "a character set aside to show nothing"],
    [0xe00ff, "a character set aside to show nothing"],
    [0xe0100, "a variation selector"],
    [0xe01ef, "a variation selector"],
    [0xe01f0, "a character set aside to show nothing"],
    [0xe0fff, "a character set aside to show nothing"],
  ];
  for (const [codePoint, kind] of unseen) {
    assert.equal(unseenKind(codePoint), kind, nameOf(codePoint));
    assert.deepEqual(
      findingsOf(`a${of(codePoint)}b`),
      [{ line: 1, codePoint, kind }],
      nameOf(codePoint),
    );
  }
});

test("refuses every character Unicode has a reader leave out, assigned yet or not", () => {
  // Every code point there is, so that a range between two that are refused is refused too.
  const leftOut = /\p{Default_Ignorable_Code_Point}|\p{Cf}/u;
  const passed = [];
  for (let codePoint = 0; codePoint <= 0x10ffff; codePoint += 1) {
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) continue;
    if (leftOut.test(of(codePoint)) && unseenKind(codePoint) === undefined) {
      passed.push(nameOf(codePoint));
    }
  }
  assert.deepEqual(passed, []);
});

test("lets a tab, a line feed and a carriage return stand, and nothing else below a space", () => {
  for (let codePoint = 0; codePoint < 0x20; codePoint += 1) {
    const stands = codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d;
    assert.equal(unseenKind(codePoint) === undefined, stands, nameOf(codePoint));
  }
});

test("says the line of each, and each of several on a line", () => {
  const text = [
    "the first line is clean",
    `an emoji ${of(0x1f6e0, 0xfe0f)} with its selector, and a joiner ${of(0x200d)} after it`,
    "",
    `${of(0xfeff)}a mark at the head of a line`,
  ].join("\n");
  assert.deepEqual(
    findingsOf(text).map(({ line, codePoint }) => `${line}: ${nameOf(codePoint)}`),
    ["2: U+FE0F", "2: U+200D", "4: U+FEFF"],
  );
});

test("finds a mark at the very head of a file, where an editor hides it", () => {
  assert.deepEqual(findingsOf(`${of(0xfeff)}# A page\n`), [
    { line: 1, codePoint: 0xfeff, kind: "a byte order mark" },
  ]);
});

test("reads a text hidden in tags, one character of it at a time", () => {
  // "hi" written in tag characters after a visible word: what a model reads and a person does not.
  const hidden = of(0xe0068, 0xe0069);
  assert.equal(findingsOf(`ready${hidden}`).length, 2);
});

test("holds through a long line and through bytes that were no text", () => {
  const long = `${"a".repeat(2_000_000)}${of(0xfe0f)}`;
  assert.deepEqual(findingsOf(long), [
    { line: 1, codePoint: 0xfe0f, kind: "a variation selector" },
  ]);
  // A lone byte of a longer sequence, read as UTF-8, is the replacement character.
  const read = Buffer.from([0x61, 0xe2, 0x82, 0x62]).toString("utf8");
  assert.deepEqual(
    findingsOf(read).map(({ codePoint }) => codePoint),
    [0xfffd],
  );
  // Half of a pair, which a file read as UTF-8 never yields, is passed over and breaks nothing.
  assert.equal(findingsOf(`a${String.fromCharCode(0xd83d)}b`).length, 0);
});

test("names a character by four digits at the least", () => {
  assert.equal(nameOf(0xad), "U+00AD");
  assert.equal(nameOf(0xfe0f), "U+FE0F");
  assert.equal(nameOf(0xe0100), "U+E0100");
});

test("lets a released changelog keep the selector it was written with, and nothing else", () => {
  const changelog = allowedIn("packages/console/CHANGELOG.md");
  assert.deepEqual([...changelog], [0xfe0f]);
  const text = `an entry with ${of(0x26a0, 0xfe0f)} and a joiner ${of(0x200d)}`;
  assert.deepEqual(
    findingsOf(text, changelog).map(({ codePoint }) => codePoint),
    [0x200d],
  );
  for (const file of [
    "docs/specs/runner/discord-status-and-sending.md",
    "skills/running-an-agent/references/discord-app.md",
    "README.md",
    "SKILLCDN.md",
    "listing/plugin/README.md",
    "packages/console/README.md",
    "packages/console/src/i18n/ko.ts",
    ".changeset/a-change.md",
    "CHANGELOG.md",
  ]) {
    assert.equal(allowedIn(file).size, 0, file);
  }
});

test("reads a file's name as it reads a text, and writes it so that the character shows", () => {
  assert.deepEqual(nameFindingsOf("docs/a-page.md"), []);
  assert.deepEqual(nameFindingsOf("docs/한국어 문서.md"), []);
  const name = `docs/a${of(0x200b)}b.md`;
  assert.deepEqual(nameFindingsOf(name), [{ codePoint: 0x200b, kind: "a zero-width character" }]);
  assert.equal(shownName(name), "docs/a<U+200B>b.md");
  // What ends a line in a text is seen there; in a name it is not.
  assert.deepEqual(
    nameFindingsOf("a\tb\nc").map(({ codePoint }) => codePoint),
    [0x09, 0x0a],
  );
  assert.equal(shownName("a\tb"), "a<U+0009>b");
  // No file may hold one in its name: what stands in a released changelog stands in its text.
  assert.equal(nameFindingsOf(`packages/console/CHANGELOG${of(0xfe0f)}.md`).length, 1);
});

test("the check itself passes a folder that is clean, and counts the texts it read", () => {
  const run = checkOf({
    "README.md": "# A page\n",
    "src/a.ts": 'const sign = "\\ufe0f";\n',
    "docs/한국어.md": "한국어 문서\r\n",
    // Bytes that are no text are not read: a picture holds every byte there is.
    "docs/picture.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x1b, 0xef, 0xb8, 0x8f]),
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^text safety: 3 files clean\n$/);
});

test("the check itself fails for one character in a new file, and names the file and the line", () => {
  // Not tracked yet: caught before the commit that would make it so.
  const fresh = checkOf({
    "README.md": "# A page\n",
    "docs/page.md": `one\ntwo ${of(0x1f6e0, 0xfe0f)}\n`,
  });
  assert.equal(fresh.status, 1);
  assert.match(fresh.stderr, /^ {2}docs\/page\.md:2: U\+FE0F, a variation selector$/m);
  assert.equal(fresh.stdout, "");
  // Tracked: the same.
  const tracked = checkOf({ "skills/a/SKILL.md": `a joiner ${of(0x200d)}\n` }, (root) =>
    git(root, "add", "--all"),
  );
  assert.equal(tracked.status, 1);
  assert.match(tracked.stderr, /^ {2}skills\/a\/SKILL\.md:1: U\+200D, a zero-width character$/m);
});

test("the check itself reads names, of a file whose bytes are no text too", () => {
  const text = checkOf({ [`docs/a${of(0x200b)}b.md`]: "a clean page\n" });
  assert.equal(text.status, 1);
  assert.match(
    text.stderr,
    /^ {2}docs\/a<U\+200B>b\.md: its name holds U\+200B, a zero-width character$/m,
  );
  const picture = checkOf({ [`a${of(0xe0041)}.png`]: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
  assert.equal(picture.status, 1);
  assert.match(picture.stderr, /a<U\+E0041>\.png: its name holds U\+E0041, a tag character/);
});

test("the check itself reads the folder it is run in, whatever repository a caller's git names", () => {
  // A hook is told of a repository by git; the check a hook runs reads its own folder all the same.
  const callers = realpathSync(mkdtempSync(join(tmpdir(), "text-safety-callers-")));
  try {
    git(callers, "init", "--quiet");
    writeFileSync(join(callers, "clean.md"), "a clean page\n");
    git(callers, "add", "--all");
    const run = checkOf({ "docs/page.md": `a joiner ${of(0x200d)}\n` }, undefined, {
      ...SCRATCH,
      GIT_DIR: join(callers, ".git"),
      GIT_WORK_TREE: callers,
      GIT_INDEX_FILE: join(callers, ".git/index"),
    });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /^ {2}docs\/page\.md:1: U\+200D, a zero-width character$/m);
  } finally {
    rmSync(callers, { recursive: true, force: true });
  }
});

test("the check itself passes over what git ignores and what is gone, and keeps the one exception", () => {
  const ignored = checkOf({
    ".gitignore": "build/\n",
    "build/out.md": `made ${of(0xfe0f)}\n`,
    "README.md": "# A page\n",
  });
  assert.equal(ignored.status, 0, ignored.stderr);
  // Tracked and taken out of the working tree: a deletion not committed yet holds nothing.
  const gone = checkOf({ "README.md": "# A page\n", "old.md": `was ${of(0xfe0f)}\n` }, (root) => {
    git(root, "add", "--all");
    rmSync(join(root, "old.md"));
  });
  assert.equal(gone.status, 0, gone.stderr);
  // A name mended by renaming the file: the name git still lists is no file's any longer.
  const renamed = checkOf({ [`docs/a${of(0x200b)}b.md`]: "a clean page\n" }, (root) => {
    git(root, "add", "--all");
    renameSync(join(root, `docs/a${of(0x200b)}b.md`), join(root, "docs/ab.md"));
  });
  assert.equal(renamed.status, 0, renamed.stderr);
  assert.match(renamed.stdout, /^text safety: 1 files clean\n$/);
  // A folder that became a file: what was tracked in it is gone, a picture and a page alike.
  const folded = checkOf(
    { "a/p.png": "no text", "a/page.md": `was ${of(0x200b)}\n`, "README.md": "# A page\n" },
    (root) => {
      git(root, "add", "--all");
      rmSync(join(root, "a"), { recursive: true });
      writeFileSync(join(root, "a"), "a file now\n");
    },
  );
  assert.equal(folded.status, 0, folded.stderr);
  assert.match(folded.stdout, /^text safety: 2 files clean\n$/);
  const released = (text) => checkOf({ "packages/console/CHANGELOG.md": text });
  assert.equal(released(`an entry with ${of(0x26a0, 0xfe0f)}\n`).status, 0);
  const more = released(`an entry with ${of(0x26a0, 0xfe0f)} and ${of(0x200d)}\n`);
  assert.equal(more.status, 1);
  assert.doesNotMatch(more.stderr, /U\+FE0F/);
  assert.match(more.stderr, /CHANGELOG\.md:1: U\+200D/);
});

test("the check itself refuses a name that is no UTF-8, and takes one for gone by its bytes alone", {
  // Windows and macOS write such a name as another or refuse it: the test is of what Linux holds.
  skip: process.platform === "linux" ? false : "a name that is no UTF-8 can be made on Linux alone",
}, () => {
  /** A name with one byte that is no UTF-8 in it, which is read as U+FFFD whatever the byte. */
  const odd = (root, byte = 0xe9) =>
    Buffer.concat([Buffer.from(join(root, "docs/caf")), Buffer.from([byte]), Buffer.from(".md")]);
  const hidden = `hidden ${of(0x200b)}\n`;
  // Not found by the name it is read as, and not gone for that: new, and tracked.
  for (const tracked of [false, true]) {
    const kept = checkOf({ "docs/page.md": "a clean page\n" }, (root) => {
      writeFileSync(odd(root), hidden);
      if (tracked) git(root, "add", "--all");
    });
    assert.equal(kept.status, 1, kept.stdout);
    assert.match(kept.stderr, /^ {2}docs\/caf.+\.md: its name holds U\+FFFD, /m);
  }
  // Mended by renaming: the name git still lists is gone, as git says by its bytes.
  const mended = checkOf({ "docs/page.md": "a clean page\n" }, (root) => {
    writeFileSync(odd(root), "a clean page\n");
    git(root, "add", "--all");
    renameSync(odd(root), join(root, "docs/cafe.md"));
  });
  assert.equal(mended.status, 0, mended.stderr);
  assert.match(mended.stdout, /^text safety: 2 files clean\n$/);
  // Two names that are read alike, one gone and one there: the one there is still refused.
  const twin = checkOf({ "docs/page.md": "a clean page\n" }, (root) => {
    writeFileSync(odd(root), "a clean page\n");
    git(root, "add", "--all");
    rmSync(odd(root));
    writeFileSync(odd(root, 0xe8), hidden);
  });
  assert.equal(twin.status, 1, twin.stdout);
  assert.match(twin.stderr, /its name holds U\+FFFD, /);
});

/** Marks the run of this file that the test below starts, which starts none itself. */
const UNDER = "CONSOLE_TEST_UNDER_A_CALLERS_GIT";

test("under the GIT_DIR of a caller, this file passes and leaves the caller's repository as it was", {
  skip: process.env[UNDER] === "1",
}, () => {
  // git hands a hook, and a command a rebase runs, its repository in the environment. A
  // repository made here stands for that caller's: one file tracked, one not.
  const callers = realpathSync(mkdtempSync(join(tmpdir(), "text-safety-callers-")));
  try {
    const git = (...argv) =>
      execFileSync("git", argv, { cwd: callers, env: SCRATCH, encoding: "utf8" });
    git("init", "--quiet");
    writeFileSync(join(callers, "tracked.md"), "a page\n");
    git("add", "tracked.md");
    writeFileSync(join(callers, "untracked.md"), "another\n");
    const stateOf = () => ({
      index: git("ls-files", "--stage"),
      configuration: readFileSync(join(callers, ".git/config"), "utf8"),
      files: readdirSync(callers).sort(),
    });
    const before = stateOf();
    const environment = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => name !== "NODE_TEST_CONTEXT"),
    );
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: {
        ...environment,
        [UNDER]: "1",
        GIT_DIR: join(callers, ".git"),
        GIT_WORK_TREE: callers,
        GIT_INDEX_FILE: join(callers, ".git/index"),
      },
      encoding: "utf8",
      timeout: 300_000,
    });
    assert.deepEqual(stateOf(), before, "its index, its configuration and its files");
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  } finally {
    rmSync(callers, { recursive: true, force: true });
  }
});
