import { catalogStateOf, kindsOf, renderKinds, restMountSchema } from "@skillcdn/core";
import { describe, expect, it } from "vitest";
import { type CliIo, EXIT, runCli } from "./cli.js";
import { lineWithout, readOnWithoutLine } from "./line.js";
import { CONSOLE_WORDS } from "./pack.js";
import { COMMIT, LISTING, ME, MOUNT, PERSON, PROJECT, WHEN } from "./testing/board.js";
import { fakeConsole, harness, IN, ORIGIN, SIGNED_IN } from "./testing/cli.js";

// The pack of a project through the console: its skills, its pages, its notes, and who keeps it.

describe("the console command", () => {
  it("says the kinds of work the pack has skills for as the skillcdn command reads them, from one answer of the console (ADR-0176, ADR-0179)", async () => {
    const folder = (path: string, description: string, skillCount: number) => ({
      kind: "directory",
      path,
      name: path,
      description,
      skillCount,
      documentCount: 0,
      size: null,
      manifestPath: null,
      language: null,
    });
    const described = {
      ...LISTING,
      counts: { skills: 5, documents: 12 },
      mount: {
        ...MOUNT,
        index: {
          ...MOUNT.index,
          skillCount: 5,
          groups: [
            folder(
              "product",
              "Markets to enter, an idea reviewed in depth. Use when the task is to find out what is so.",
              3,
            ),
            folder(
              "design",
              "Decks and card news, each rendered and checked. Use when it is seen.",
              1,
            ),
            // A folder of documents alone is no kind of work the pack has a skill for.
            folder("docs", "What the skills share.", 0),
          ],
        },
      },
    };
    const { fetch, calls } = fakeConsole({ [`GET ${IN}/skills`]: { body: described } });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--kinds"], h.io)).toBe(EXIT.ok);
    // The jobs each folder's description begins with, a folder as a read takes it; a skill
    // that no described folder holds by its own file, so that every skill is behind a line;
    // then what a job of one of them begins with, in the words of this pack's commands.
    expect(h.out()).toBe(
      [
        "The pack has skills for these kinds of work (5 skills); read once, the kinds hold for the conversation:",
        "design/: Decks and card news, each rendered and checked",
        "product/: Markets to enter, an idea reviewed in depth",
        "review/SKILL.md: Reviews a change",
        `A job of one of these kinds begins with its skill. Find it by two or three nouns of the job, kept to the kind's folder: console skills --search "<words>" --path <the kind's folder> --limit 5`,
        "Load it by the path of its SKILL.md: console skill <its path>",
        "A job of none of these kinds needs no search.",
        "",
      ].join("\n"),
    );
    // The lines, their bound and the sentences are the library's own, made of the mount's
    // answer: nothing of them is worded here, so that the two commands say one thing. What is
    // the console's is the two lines a job goes on with, handed over as lines (ADR-0202): the
    // search with the words, the kind's folder as --path and a few results, and the load.
    const state = catalogStateOf(restMountSchema.parse(described.mount));
    if (state.status !== "ready") {
      throw new Error("the invented index is ready");
    }
    expect(h.out()).toBe(
      `${renderKinds(kindsOf(state.catalog), {
        ...CONSOLE_WORDS,
        searchKind: `console skills --search "<words>" --path <the kind's folder> --limit 5`,
        loadFound: "console skill <its path>",
      })}\n`,
    );
    // One answer of the console, the one a listing is made of: nothing is searched.
    expect(calls.map((call) => call.key)).toEqual([`GET ${IN}/skills`]);
    // Asked of a project named on the line, as a take in a desk says it, the search and the
    // load the kinds end with are asked of that project too: without it a desk reads the
    // organization's pack, which may be another.
    const named = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--kinds", "--project", "web"], named.io)).toBe(EXIT.ok);
    expect(named.out()).toContain(
      `\nA job of one of these kinds begins with its skill. Find it by two or three nouns of the job, kept to the kind's folder: console skills --search "<words>" --path <the kind's folder> --limit 5 --project web\nLoad it by the path of its SKILL.md: console skill <its path> --project web\nA job of none of these kinds needs no search.\n`,
    );
    // A word of where the pack is read that no shell spelling serves: a sentence stands in
    // place of each line, the skillcdn command's own, which says what to give the command.
    const unspelled = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--kinds", "--account", "it's $me"], unspelled.io)).toBe(
      EXIT.ok,
    );
    expect(unspelled.out()).toContain(
      `kept to the kind's folder: ${lineWithout("console skills --search", "the words, the kind's folder after --path and where this pack is read, each")}\nLoad it by the path of its SKILL.md: ${lineWithout("console skill", "its path and where this pack is read, each")}\n`,
    );
    expect(unspelled.out()).not.toContain("--limit 5");
    // --json is the kinds as that command prints them as data.
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--kinds", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out())).toEqual({
      kinds: [
        { path: "design/", jobs: "Decks and card news, each rendered and checked", skills: 1 },
        { path: "product/", jobs: "Markets to enter, an idea reviewed in depth", skills: 3 },
        { path: "review/SKILL.md", jobs: "Reviews a change", skills: 1 },
      ],
      skillCount: 5,
      beyond: 0,
    });
    // A pack that describes no folder of skills is said by its skills, each by its own file.
    const flat = fakeConsole({ [`GET ${IN}/skills`]: { body: LISTING } });
    const f = harness({ fetch: flat.fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--kinds"], f.io)).toBe(EXIT.ok);
    expect(f.out()).toBe(
      `The pack has skills for these kinds of work (1 skill); read once, the kinds hold for the conversation:\nreview/SKILL.md: Reviews a change\nA job of one of these kinds begins with its skill. Find it by two or three nouns of the job, kept to the kind's folder: console skills --search "<words>" --path <the kind's folder> --limit 5\nLoad it by the path of its SKILL.md: console skill <its path>\nA job of none of these kinds needs no search.\n`,
    );
    // An index that is not there to read is said as that, never as a pack with no skill.
    const indexing = fakeConsole({
      [`GET ${IN}/skills`]: {
        body: { ...LISTING, mount: { ...MOUNT, index: { status: "indexing" } } },
      },
    });
    const i = harness({ fetch: indexing.fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--kinds"], i.io)).toBe(EXIT.failed);
    expect(i.out()).toBe("");
    expect(i.err()).toContain("index.indexing");
    // The kinds are of the pack whole: nothing narrows them, and a mistake is answered with
    // the form to type.
    for (const extra of [
      ["design"],
      ["--search", "deck"],
      ["--limit", "3"],
      ["--rows"],
      ["--full"],
    ]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["skills", "--kinds", ...extra], wrong.io)).toBe(EXIT.usage);
      expect(wrong.err()).toContain("--kinds goes alone: console skills --kinds");
      expect(wrong.out()).toBe("");
    }
    // A pack that is not there to read ends the command as refused, as every read of it does.
    const none = fakeConsole({
      [`GET ${IN}/skills`]: {
        body: { ...LISTING, status: "none", address: null, mount: null, items: [] },
      },
    });
    const n = harness({ fetch: none.fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--kinds"], n.io)).toBe(EXIT.failed);
    expect(n.out()).toBe("");
    expect(n.err()).toContain("No skills address");
  });

  it("lists the pack as a client is told of it on connect, every skill with the documents counted, and where the console's own skills are", async () => {
    const { fetch } = fakeConsole({ [`GET ${IN}/skills`]: { body: LISTING } });
    const h = harness({
      fetch,
      env: SIGNED_IN,
      skillsDir: "/usr/lib/node_modules/@skillcdn/console/skills/",
    });
    expect(await runCli(["skills"], h.io)).toBe(EXIT.ok);
    const out = h.out();
    expect(out).toContain("skills at /gh/acme/skills, served by https://skillcdn.test: ready");
    // What a client is told on connect, with the reads named as the console's commands.
    expect(out).toContain("Skills and documents from acme/skills (commit 0123456)");
    expect(out).toContain("Acme: What Acme does, as skills.");
    expect(out).toContain("review/SKILL.md: Reviews a change.");
    expect(out).toContain(
      "console skills <folder> explores folders and outlines a file by its headings; console skills --search matches original words (usually English) and names the sections that matched. console skill loads an exact SKILL.md path",
    );
    expect(out).toContain(
      "console skill --file reads optional references, or one section by its offset and limit.",
    );
    // A connection's instructions name no prefix of the skills' URIs (SkillCDN 0.8): a skill's
    // own URI comes with it, under --json.
    expect(out).not.toContain("skill://");
    // Every skill; the documents outside them are counted, with the commands that read them,
    // and not listed (SkillCDN 0.6.3): a pack of documents holds hundreds.
    expect(out).toContain("1 skill and 1 document in acme/skills (commit 0123456):");
    expect(out).toContain("1. skill: review (review/SKILL.md)\n   Reviews a change.");
    expect(out).not.toContain("document: docs/guide.md");
    expect(out).toContain(
      "The 1 document outside the skills is not listed here: console skills <folder> lists a folder with what it holds, and console skills --search finds them by what they say.",
    );
    // A reader of a command is told of parts and of the command that prints the next, no cursor.
    expect(out).toContain("a long skill comes in parts, each ending with the command that prints");
    expect(out).not.toContain("nextCursor");
    // Where a person connects an agent of its own, and where the console's own skills are.
    expect(out).toContain("a person makes at https://skillcdn.test/gh/acme/skills");
    expect(out).toContain(
      "The console's own skills, for working the board and keeping a desk: /usr/lib/node_modules/@skillcdn/console/skills/",
    );
    const none = fakeConsole({
      [`GET ${IN}/skills`]: {
        body: {
          address: null,
          source: "https://skillcdn.ai",
          page: null,
          status: "none",
          refusal: null,
          items: [],
          mount: null,
        },
      },
    });
    // A pack that is not there to read ends the command as refused, as the skillcdn command
    // ends on one (ADR-0118): the words on standard error, and nothing printed as if it were the pack.
    const n = harness({ fetch: none.fetch, env: SIGNED_IN });
    expect(await runCli(["skills"], n.io)).toBe(EXIT.failed);
    expect(n.out()).toBe("");
    expect(n.err()).toBe(
      "No skills address: neither this project nor the console names one.\nThe plugins of this console have skills of their own: console plugins lists the plugins, console plugin <key> skills the skills of one.\n",
    );
    const down = fakeConsole({
      [`GET ${IN}/skills`]: {
        body: {
          ...LISTING,
          status: "unavailable",
          refusal: { code: "network", message: "No answer.", sourceUrl: null, directories: [] },
          items: [],
          mount: null,
        },
      },
    });
    const d = harness({ fetch: down.fetch, env: SIGNED_IN });
    expect(await runCli(["skills"], d.io)).toBe(EXIT.failed);
    expect(d.out()).toBe("");
    expect(d.err()).toContain(
      "skills at /gh/acme/skills, served by https://skillcdn.test: unavailable",
    );
    expect(d.err()).toContain("could not be reached");
    expect(d.err()).toContain("No answer.");
    // --json still prints what the console answered, which says the status, and ends the same.
    const dj = harness({ fetch: down.fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--json"], dj.io)).toBe(EXIT.failed);
    expect(JSON.parse(dj.out())).toMatchObject({ status: "unavailable" });
    // A pack read from the console's machine has no deployment and no page.
    const local = fakeConsole({
      [`GET ${IN}/skills`]: {
        body: {
          ...LISTING,
          address: "/local/acme/skills",
          source: null,
          page: null,
          items: [
            { ...LISTING.items[0], page: null, uri: "skill://local/acme/skills/review/SKILL.md" },
          ],
          mount: {
            ...MOUNT,
            address: "/local/acme/skills",
            repository: { ...MOUNT.repository, host: "local", defaultBranch: "", avatar: "" },
            verified: true,
          },
        },
      },
    });
    const l = harness({ fetch: local.fetch, env: SIGNED_IN });
    expect(await runCli(["skills"], l.io)).toBe(EXIT.ok);
    expect(l.out()).toContain(
      "skills at /local/acme/skills, read from the console's machine: ready",
    );
    expect(l.out()).not.toContain("skill://");
    expect(l.out()).not.toContain("a person makes at");
  });
});

// How a part of a skill that is not its last ends: the skillcdn command's own words (SkillCDN
// 0.6.2), which say to read on now, then the command that reads the next part, alone on the
// last line. The console prints nothing after it; the sentence itself is held by that
// command's tests.
const endsWithNext = (printed: string, line: string): boolean =>
  printed.includes("This part ends before the skill does: ") &&
  printed.endsWith(`until a part says the skill is complete:\n${line}\n`);

/** What the last part of a skill read in parts says at its end, in the same command's words. */
const LAST_PART = "Skill context is complete: this was its last part.\n";

/**
 * What the console prints after the last part of a skill of the project's pack, and after one
 * that came whole (ADR-0178): the command that leaves a note on it, with the skill's folder and
 * where the pack is read, as the load was asked.
 */
const noteLine = (folder: string, where = ""): string =>
  `Skill wrong or lacking, result corrected by a person, or another way better? Say so as behavior, without the run's own material: console skill note ${folder} "<what the run showed>"${where}\n`;

describe("the pack of the project, through the console (ADR-0028)", () => {
  const AT = {
    address: "/gh/acme/skills",
    source: "https://skillcdn.test",
    page: "https://skillcdn.test/gh/acme/skills",
    status: "ready",
    refusal: null,
  };
  const SKILL = {
    path: "review/SKILL.md",
    ruleChain: [{ path: "SKILLCDN.md", body: "Be kind", truncated: true }],
    references: [{ href: "guide.md", path: "review/guide.md", status: "available" }],
    complete: false,
    nextCursor: "two",
    includedContents: [],
    name: "review",
    directory: "review",
    description: "Reviews a change.",
    license: "MIT",
    compatibility: null,
    allowedTools: null,
    metadata: {},
    body: "Read the ",
    files: ["review/guide.md"],
    filesTruncated: false,
    included: [],
    warnings: [],
    translations: {},
    serving: {
      license: { kind: "permissive", name: "MIT", source: "LICENSE" },
      full: true,
      sourceUrl: "https://github.com/acme/skills/blob/main/review/SKILL.md",
    },
    rules: { path: "SKILLCDN.md", body: "Be kind", truncated: true },
  };
  const PAGE_ONE = { ...AT, read: { status: "ready", commit: COMMIT, skill: SKILL } };
  const PAGE_TWO = {
    ...AT,
    read: {
      status: "ready",
      commit: COMMIT,
      skill: {
        ...SKILL,
        ruleChain: [{ path: "SKILLCDN.md", body: ".", truncated: false }],
        body: "diff.",
        includedContents: [{ path: "review/checklist.md", content: "- tests", truncated: false }],
        included: ["review/checklist.md"],
        complete: true,
        nextCursor: null,
      },
    },
  };
  const file = (
    path: string,
    content: string,
    offset: number,
    nextOffset: number | null,
    totalLength: number,
  ) => ({
    ...AT,
    read: { kind: "file", commit: COMMIT, path, content, offset, nextOffset, totalLength },
  });

  it("reads a skill whole, its rules first, page after page, rendered as a model is given it; and a file of the pack", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}/skills/one?path=review%2FSKILL.md`]: { body: PAGE_ONE },
      [`GET ${IN}/skills/one?path=review%2FSKILL.md&cursor=two`]: { body: PAGE_TWO },
      [`GET ${IN}/skills/file?path=review%2Fguide.md&limit=24000`]: {
        body: file("review/guide.md", "How to ", 0, 7, 14),
      },
      [`GET ${IN}/skills/file?path=review%2Fguide.md&offset=7&limit=24000`]: {
        body: file("review/guide.md", "review.", 7, null, 14),
      },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "review/SKILL.md"], h.io)).toBe(EXIT.ok);
    const out = h.out();
    expect(out).toContain(
      "Skill: review\nSource: acme/skills (commit 0123456)\nDescription: Reviews a change.",
    );
    expect(out).toContain("MIT");
    expect(out).toContain(
      "Supporting files, readable with console skill --file:\n- review/guide.md",
    );
    // The pages joined: the rules, the body, the included file, each whole.
    expect(out).toContain("Be kind.");
    expect(out).toContain("Read the diff.");
    expect(out).toContain("review/checklist.md");
    expect(out).toContain("- tests");
    expect(out).not.toContain("Skill context is incomplete");
    expect(out).toContain("review/guide.md (available)");
    // A skill that came whole ends with the command that leaves a note on it, by its folder.
    expect(out.endsWith(`\n${noteLine("review")}`)).toBe(true);
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/skills`,
      `GET ${IN}/skills/one?path=review%2FSKILL.md`,
      `GET ${IN}/skills/one?path=review%2FSKILL.md&cursor=two`,
    ]);
    // A file is read a page at a time, as the skillcdn command reads one (ADR-0118, ADR-0124):
    // a page a host shows whole unless --limit says otherwise, and where the next begins, which
    // --offset then reads.
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "--file", "review/guide.md"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain("File: review/guide.md (characters 0 to 7 of 14)");
    expect(read.out()).toContain("More follows: call console skill --file with offset 7.");
    expect(read.out()).toContain("--- content ---\nHow to \n");
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/skills/file?path=review%2Fguide.md&limit=24000`);
    const rest = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "--file", "review/guide.md", "--offset", "7"], rest.io)).toBe(
      EXIT.ok,
    );
    expect(rest.out()).toContain("File: review/guide.md (characters 7 to 14 of 14)");
    expect(rest.out()).toContain("--- content ---\nreview.");
    expect(rest.out()).not.toContain("More follows");
    expect(calls.at(-1)?.key).toBe(
      `GET ${IN}/skills/file?path=review%2Fguide.md&offset=7&limit=24000`,
    );
    // The URI console skills lists beside the path is taken too; one of another pack is not.
    const byUri = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "skill://gh/acme/skills/review/SKILL.md"], byUri.io)).toBe(
      EXIT.ok,
    );
    expect(byUri.out()).toContain("Read the diff.");
    const elsewhere = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "skill://gh/other/pack/review/SKILL.md"], elsewhere.io)).toBe(
      EXIT.usage,
    );
    expect(elsewhere.err()).toContain(
      "That URI is of another pack, /gh/other/pack; this project's pack is at /gh/acme/skills",
    );
    const odd = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "skill://elsewhere/review/SKILL.md"], odd.io)).toBe(EXIT.usage);
    expect(odd.err()).toContain("Not a skill's URI the console knows");
    // Described only: named and pointed at, nothing of its body.
    const described = harness({
      fetch: fakeConsole({
        [`GET ${IN}/skills`]: { body: LISTING },
        [`GET ${IN}/skills/one?path=review%2FSKILL.md`]: {
          body: {
            ...PAGE_ONE,
            read: {
              ...PAGE_ONE.read,
              skill: {
                ...SKILL,
                complete: true,
                nextCursor: null,
                body: "",
                serving: {
                  license: { kind: "restrictive", name: "BUSL-1.1", source: null },
                  full: false,
                  sourceUrl: "https://github.com/acme/skills/blob/main/review/SKILL.md",
                },
              },
            },
          },
        },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["skill", "review/SKILL.md"], described.io)).toBe(EXIT.ok);
    expect(described.out()).toContain("Described only");
    expect(described.out()).toContain("https://github.com/acme/skills/blob/main/review/SKILL.md");
    expect(described.out()).not.toContain("Supporting files");
    // The token the project holds no longer works: said in words, with what an owner does.
    const refused = harness({
      fetch: fakeConsole({
        [`GET ${IN}/skills`]: { body: LISTING },
        [`GET ${IN}/skills/one?path=review%2FSKILL.md`]: {
          body: {
            ...AT,
            status: "token_invalid",
            refusal: {
              code: "auth.invalid_token",
              message: "The token is no good here.",
              sourceUrl: null,
              directories: [],
            },
            read: null,
          },
        },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["skill", "review/SKILL.md"], refused.io)).toBe(EXIT.failed);
    expect(refused.out()).toBe("");
    expect(refused.err()).toContain(
      "skill at /gh/acme/skills, served by https://skillcdn.test: token_invalid",
    );
    expect(refused.err()).toContain("console project pack-token");
    expect(refused.err()).toContain("The token is no good here.");
    const nothing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill"], nothing.io)).toBe(EXIT.usage);
  });

  it("reads a file of the pack by --file alone, browses a folder a page at a time, and searches by words", async () => {
    const entry = {
      name: null,
      description: null,
      skillCount: 0,
      documentCount: 0,
      size: null,
      manifestPath: null,
      language: null,
    };
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}/skills/file?path=README.md&limit=24000`]: {
        body: file("README.md", "The pack.", 0, null, 9),
      },
      [`GET ${IN}/skills/browse?path=docs`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            path: "docs",
            overview: {
              path: "docs/README.md",
              title: "Documentation",
              description: "How the docs are organized.",
            },
            entries: [
              {
                ...entry,
                kind: "directory",
                path: "docs/adr",
                name: "Decisions",
                documentCount: 54,
                overviewPath: "docs/adr/README.md",
              },
              {
                ...entry,
                kind: "skill",
                path: "docs/review/SKILL.md",
                name: "review",
                description: "Reviews a change.",
                license: { kind: "permissive", name: "MIT", source: null },
              },
              {
                ...entry,
                kind: "file",
                path: "docs/architecture.md",
                name: "Architecture",
                size: 1234,
              },
            ],
            diagnostics: [],
            nextCursor: "two",
          },
        },
      },
      [`GET ${IN}/skills/browse?path=docs&cursor=two`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            path: "docs",
            entries: [
              { ...entry, kind: "file", path: "docs/roadmap.md", name: "Roadmap", size: 99 },
            ],
            diagnostics: [],
            nextCursor: null,
          },
        },
      },
      [`GET ${IN}/skills/find?query=review&path=docs&limit=5`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            query: "review",
            path: "docs",
            items: [
              {
                kind: "skill",
                path: "docs/review/SKILL.md",
                name: "review",
                directory: "docs/review",
                description: "Reviews a change.",
                translations: {},
                files: [{ path: "docs/review/guide.md", title: "Guide", summary: null }],
                moreFiles: 2,
                license: { kind: "permissive", name: "MIT", source: null },
              },
              {
                kind: "document",
                path: "docs/handbook.md",
                title: "Handbook",
                summary: "Welcome.",
                skillDirectory: null,
              },
            ],
            diagnostics: [],
            nextCursor: "more",
            totals: null,
          },
        },
      },
    });
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "--file", "README.md"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain("File: README.md (9 characters)");
    expect(read.out()).toContain("--- content ---\nThe pack.");
    // The folder whole, across its pages, as browse_repo lays it out, with the reads named as the commands.
    const browsed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs"], browsed.io)).toBe(EXIT.ok);
    const folder = browsed.out();
    expect(folder).toContain("Folder: docs\nSource: acme/skills (commit 0123456)");
    expect(folder).toContain("Documentation");
    // A file is named by the line that reads it, which is run as it stands: no full stop.
    expect(folder).toContain("\nOptional overview: console skill --file docs/README.md\n");
    expect(folder).toContain(
      "- directory: docs/adr (Decisions); 0 skills, 54 documents; overview: docs/adr/README.md",
    );
    expect(folder).toContain("- skill: docs/review/SKILL.md (review)");
    expect(folder).toContain("- file: docs/architecture.md (Architecture)");
    // One page, as the skillcdn command browses (ADR-0118): a page that ends before the folder
    // does ends with the command that reads the next, a line to run, and names no cursor
    // (SkillCDN 0.6.3).
    expect(folder).not.toContain("docs/roadmap.md");
    expect(folder.endsWith("\n\nNext page: console skills docs --cursor two\n")).toBe(true);
    expect(folder).not.toContain("nextCursor");
    const next = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs", "--cursor", "two"], next.io)).toBe(EXIT.ok);
    expect(next.out()).toContain("- file: docs/roadmap.md (Roadmap)");
    expect(next.out()).not.toContain("Next page");
    expect(calls.map((call) => call.key).filter((key) => key.includes("browse"))).toEqual([
      `GET ${IN}/skills/browse?path=docs`,
      `GET ${IN}/skills/browse?path=docs&cursor=two`,
    ]);
    // A folder as a listing prints it, with its closing slash, is the same folder.
    const slashed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs/"], slashed.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/skills/browse?path=docs`);
    // --limit says how long a page of a folder is, within what the pack takes.
    const sized = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs", "--limit", "500"], sized.io)).toBe(EXIT.usage);
    expect(sized.err()).toContain("--limit takes an integer between 1 and 200");
    // One page of a search, as the skillcdn command's find prints it (ADR-0179): each result
    // with what choosing needs, a skill's matching files on one line by their paths in its
    // folder, and the folder the search was kept to named in the first sentence.
    const found = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["skills", "--search", "review", "--path", "docs", "--limit", "5"], found.io),
    ).toBe(EXIT.ok);
    const results = found.out();
    expect(results).toContain(
      '2 results for "review" under docs/ in acme/skills (commit 0123456):',
    );
    expect(results).toContain("1. skill: review (docs/review/SKILL.md)\n   Reviews a change.");
    expect(results).toContain("   Matching files in its folder: guide.md (2 more)");
    expect(results).toContain("2. document: docs/handbook.md - Handbook\n   Welcome.");
    // Where a skill was found, the next step is said once, after the results: the command that
    // loads it. No line of the console's own stands above a search.
    expect(results.startsWith('2 results for "review"')).toBe(true);
    expect(results).toContain(
      "\nLoad the one that fits, or go on without one where none does: console skill <its path>\n",
    );
    expect(results).not.toContain("A skill is loaded");
    // A page that ends before what was found does ends with the command that reads the next,
    // asked as this one was: the words, the folder with --path and the length.
    expect(
      results.endsWith(
        "\nNext page: console skills --search review --path docs --limit 5 --cursor more\n",
      ),
    ).toBe(true);
    expect(results).not.toContain("nextCursor");
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/skills/find?query=review&path=docs&limit=5`);
    // Where the pack is read is said again in both lines, as it was said for this page; --full,
    // which prints everything the search keeps of a result, goes on to the next page too.
    const elsewhere = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "skills",
          "--search",
          "review",
          "--path",
          "docs",
          "--limit",
          "5",
          "--full",
          "--project",
          "web",
        ],
        elsewhere.io,
      ),
    ).toBe(EXIT.ok);
    expect(elsewhere.out()).toContain(
      "\nLoad the one that fits, or go on without one where none does: console skill <its path> --project web\n",
    );
    expect(elsewhere.out()).toContain(
      "   Matching files:\n   - docs/review/guide.md - Guide\n   - ... (2 more)",
    );
    expect(
      elsewhere
        .out()
        .endsWith(
          "\nNext page: console skills --search review --path docs --limit 5 --full --cursor more --project web\n",
        ),
    ).toBe(true);
    // A folder is read without --search, and --path and --full go with it alone.
    expect(await runCli(["skills", "--path", "docs"], harness({ fetch, env: SIGNED_IN }).io)).toBe(
      EXIT.usage,
    );
    const fullAlone = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs", "--full"], fullAlone.io)).toBe(EXIT.usage);
    expect(fullAlone.err()).toContain("--full goes with --search");
    // The JSON the console answered: the one page, as it came.
    const json = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs", "--json"], json.io)).toBe(EXIT.ok);
    const parsed = JSON.parse(json.out()) as {
      read: { entries: { path: string }[]; nextCursor: string | null };
    };
    expect(parsed.read.entries.map((entry) => entry.path)).toEqual([
      "docs/adr",
      "docs/review/SKILL.md",
      "docs/architecture.md",
    ]);
    expect(parsed.read.nextCursor).toBe("two");
    expect(await runCli(["skills", "--limit", "5"], harness({ fetch, env: SIGNED_IN }).io)).toBe(
      EXIT.usage,
    );
    expect(
      await runCli(
        ["skills", "--search", "x", "--limit", "99"],
        harness({ fetch, env: SIGNED_IN }).io,
      ),
    ).toBe(EXIT.usage);
  });

  it("takes every bare word of a search as the query, as the skillcdn command's find does, and a folder with --path alone (ADR-0179)", async () => {
    const answered = (query: string, nextCursor: string | null = null) => ({
      body: {
        ...AT,
        read: {
          status: "ready",
          commit: COMMIT,
          query,
          path: "",
          items: [
            {
              kind: "document",
              path: "docs/handbook.md",
              title: "Handbook",
              summary: "Welcome.",
              skillDirectory: null,
            },
          ],
          diagnostics: [],
          nextCursor,
          totals: null,
        },
      },
    });
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}/skills/find?query=card+news&limit=2`]: answered("card news", "more"),
      [`GET ${IN}/skills/find?query=card+news`]: answered("card news"),
      [`GET ${IN}/skills/find?query=card+news&path=design`]: answered("card news"),
      [`GET ${IN}/skills/find?query=review+docs`]: answered("review docs"),
    });
    const asks = async (...typed: string[]): Promise<{ out: string; key: string | undefined }> => {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(typed, ran.io), typed.join(" ")).toBe(EXIT.ok);
      expect(ran.err(), typed.join(" ")).toBe("");
      return { out: ran.out(), key: calls.at(-1)?.key };
    };
    // The second word was read as a folder: one word was searched in a folder nobody named,
    // nothing was found, and the answer did not say where it had looked.
    const two = await asks("skills", "--search", "card", "news", "--limit", "2");
    expect(two.key).toBe(`GET ${IN}/skills/find?query=card+news&limit=2`);
    expect(two.out).toContain('1 result for "card news" in acme/skills (commit 0123456):');
    // The line that reads the next page says the words as one word, which every version of
    // the command reads as the query.
    expect(
      two.out.endsWith(
        "\nNext page: console skills --search 'card news' --limit 2 --cursor more\n",
      ),
    ).toBe(true);
    // In quotes, a flag between the words, a word before the flag: one query, in the order typed.
    for (const typed of [
      ["skills", "--search", "card news"],
      ["skills", "--search", "card", "--json", "news"],
      ["skills", "card", "--search", "news"],
      ["skills", "--search=card", "news"],
    ]) {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(typed, ran.io), typed.join(" ")).toBe(EXIT.ok);
      expect(calls.at(-1)?.key, typed.join(" ")).toBe(`GET ${IN}/skills/find?query=card+news`);
    }
    // A folder keeps a search to it with --path, and a word after the words is a word of them:
    // the form of before, which read that word as the folder, is a search of two words now.
    expect((await asks("skills", "--search", "card", "news", "--path", "design")).key).toBe(
      `GET ${IN}/skills/find?query=card+news&path=design`,
    );
    // A folder as the kinds and a listing print it, with its closing slash, is the same
    // folder: the deployment refuses a path that ends with one.
    expect((await asks("skills", "--search", "card", "news", "--path", "design/")).key).toBe(
      `GET ${IN}/skills/find?query=card+news&path=design`,
    );
    expect((await asks("skills", "--search", "review", "docs")).key).toBe(
      `GET ${IN}/skills/find?query=review+docs`,
    );
    // Without --search a second bare word is not understood, and the answer says both forms.
    const stray = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs", "guides"], stray.io)).toBe(EXIT.usage);
    expect(stray.err()).toContain(
      'Say one folder, or the words of a search after --search: console skills [<folder>], or console skills --search "<words>" [--path <folder>] [--full] [--limit <n>]',
    );
    const blank = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--search", " "], blank.io)).toBe(EXIT.usage);
    expect(blank.err()).toContain('Say what to search for: console skills --search "<words>"');
    // How a result matches is judged where the search runs and comes with the answer
    // (SkillCDN 0.6.4): the command says it as that command does, and where no result matches
    // closely the first sentence says so, which is how a job is known to have no skill here.
    const skillFound = (match: Record<string, unknown>) => ({
      kind: "skill",
      path: "review/SKILL.md",
      name: "review",
      directory: "review",
      description: "Reviews a change.",
      translations: {},
      files: [],
      moreFiles: 0,
      match,
    });
    const judged = (query: string, match: Record<string, unknown>) => {
      const answer = answered(query);
      return {
        body: { ...answer.body, read: { ...answer.body.read, items: [skillFound(match)] } },
      };
    };
    const matching = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}/skills/find?query=review+change`]: judged("review change", {
        strength: "close",
        by: ["words", "meaning"],
        words: 1,
        similarity: 0.71,
      }),
      [`GET ${IN}/skills/find?query=press+release`]: judged("press release", {
        strength: "loose",
        by: ["words"],
        words: 0,
      }),
    });
    const close = harness({ fetch: matching.fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--search", "review", "change"], close.io)).toBe(EXIT.ok);
    expect(close.out()).toContain(
      "1. skill: review (review/SKILL.md); a close match by words and meaning\n",
    );
    expect(close.out()).toContain("Load the one that fits");
    const loose = harness({ fetch: matching.fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--search", "press", "release"], loose.io)).toBe(EXIT.ok);
    expect(loose.out().startsWith('No close match for "press release" in acme/skills')).toBe(true);
    expect(loose.out()).not.toContain("Load the one that fits");
    // A plugin's pack is read by the same words.
    const plugged = fakeConsole({
      "GET /api/v1/plugins/hello/skills": { body: LISTING },
      "GET /api/v1/plugins/hello/skills/find?query=card+news": answered("card news"),
    });
    const hello = harness({ fetch: plugged.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "skills", "--search", "card", "news"], hello.io)).toBe(
      EXIT.ok,
    );
    expect(plugged.calls.at(-1)?.key).toBe("GET /api/v1/plugins/hello/skills/find?query=card+news");
  });

  it("outlines a document of the pack a page at a time, and reads one section of it as asked (SkillCDN 0.4)", async () => {
    const outline = (headings: unknown[], nextCursor: string | null) => ({
      ...AT,
      read: {
        status: "ready",
        commit: COMMIT,
        path: "docs/guide.md",
        outline: { path: "docs/guide.md", size: 400, totalLength: 390, headings, truncated: false },
        entries: [],
        diagnostics: [],
        nextCursor,
      },
    });
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}/skills/browse?path=docs%2Fguide.md`]: {
        body: outline([{ level: 1, text: "Guide", offset: 0, length: 120 }], "two"),
      },
      [`GET ${IN}/skills/browse?path=docs%2Fguide.md&cursor=two`]: {
        body: outline([{ level: 2, text: "Setup", offset: 120, length: 270 }], null),
      },
      [`GET ${IN}/skills/file?path=docs%2Fguide.md&offset=120&limit=5`]: {
        body: file("docs/guide.md", "Setup", 120, 125, 390),
      },
      [`GET ${IN}/skills/file?path=docs%2Fguide.md&limit=400`]: {
        body: file("docs/guide.md", "Whole.", 0, null, 6),
      },
    });
    // A page of the outline, with the read that takes a section named as the command; a page
    // that ends before the outline does ends with the command that reads the next, as a
    // folder's does.
    const outlined = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs/guide.md"], outlined.io)).toBe(EXIT.ok);
    const printed = outlined.out();
    expect(printed).toContain("File: docs/guide.md (390 characters; 1 heading)");
    expect(printed).toContain(
      "Outline; a section is read with console skill --file: the path, its offset and its limit.\n- # Guide (offset 0, limit 120)\n",
    );
    expect(printed.endsWith("\n\nNext page: console skills docs/guide.md --cursor two\n")).toBe(
      true,
    );
    expect(printed).not.toContain("nextCursor");
    const further = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs/guide.md", "--cursor", "two"], further.io)).toBe(EXIT.ok);
    expect(further.out()).toContain("## Setup (offset 120, limit 270)");
    expect(further.out()).not.toContain("Next page");
    expect(calls.map((call) => call.key).filter((key) => key.includes("browse"))).toEqual([
      `GET ${IN}/skills/browse?path=docs%2Fguide.md`,
      `GET ${IN}/skills/browse?path=docs%2Fguide.md&cursor=two`,
    ]);
    const json = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "docs/guide.md", "--json"], json.io)).toBe(EXIT.ok);
    const parsed = JSON.parse(json.out()) as {
      read: {
        outline: { headings: { text: string }[] };
        entries: unknown[];
        nextCursor: string | null;
      };
    };
    expect(parsed.read.outline.headings.map((heading) => heading.text)).toEqual(["Guide"]);
    expect(parsed.read.entries).toEqual([]);
    expect(parsed.read.nextCursor).toBe("two");
    // One section as the outline named it: the page as asked, saying where the file continues.
    const section = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["skill", "--file", "docs/guide.md", "--offset", "120", "--limit", "5"],
        section.io,
      ),
    ).toBe(EXIT.ok);
    expect(section.out()).toContain(
      "File: docs/guide.md (characters 120 to 125 of 390)\nSource: acme/skills (commit 0123456)\nThe file continues at offset 125.",
    );
    expect(section.out()).toContain("--- content ---\nSetup");
    expect(section.out()).not.toContain("More follows");
    // A limit that reaches the end of the file asks for nothing more.
    const whole = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "--file", "docs/guide.md", "--limit", "400"], whole.io)).toBe(
      EXIT.ok,
    );
    expect(whole.out()).toContain("File: docs/guide.md (6 characters)");
    expect(whole.out()).not.toContain("continues");
    // The flags go with --file, within their bounds.
    for (const args of [
      ["skill", "review/SKILL.md", "--offset", "1"],
      ["skill", "--limit", "5"],
      ["skill", "--file", "docs/guide.md", "--limit", "0"],
      ["skill", "--file", "docs/guide.md", "--limit", "100001"],
      ["skill", "--file", "docs/guide.md", "--offset", "x"],
      ["skill", "--file", "docs/guide.md", "--offset", "1.5"],
    ]) {
      const h = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, h.io), args.join(" ")).toBe(EXIT.usage);
    }
  });

  it("loads a skill by its folder too, says so where no skill is at a path, and names the load after a listing, a search saying its own next step", async () => {
    const LOAD =
      "A skill is loaded, its rules first, with console skill <the path of its SKILL.md>, a long one in parts; --file reads a file of the pack as it is, without the rules.";
    const nothing = (code: string, message: string) => ({
      ...AT,
      status: "not_found",
      refusal: { code, message, sourceUrl: null, directories: [] },
      read: null,
    });
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}/skills/one?path=review%2FSKILL.md`]: { body: PAGE_ONE },
      [`GET ${IN}/skills/one?path=review%2FSKILL.md&cursor=two`]: { body: PAGE_TWO },
      [`GET ${IN}/skills/one?path=SKILL.md`]: {
        body: nothing("skill.not_found", "No skill at that SKILL.md path."),
      },
      [`GET ${IN}/skills/one?path=docs%2Fguide.md%2FSKILL.md`]: {
        body: nothing("skill.not_found", "No skill at that SKILL.md path."),
      },
      [`GET ${IN}/skills/file?path=review%2Fnothing.md&limit=24000`]: {
        body: nothing("file.not_found", "No file at that path in this pack."),
      },
      [`GET ${IN}/skills/one?path=hidden%2FSKILL.md`]: {
        body: nothing("mount.repo_not_found", "Nothing is served here to the asker."),
      },
      [`GET ${IN}/skills/find?query=review`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            query: "review",
            path: "",
            items: [
              {
                kind: "skill",
                path: "review/SKILL.md",
                name: "review",
                directory: "review",
                description: "Reviews a change.",
                translations: {},
                files: [],
                moreFiles: 0,
                license: { kind: "permissive", name: "MIT", source: null },
              },
            ],
            diagnostics: [],
            nextCursor: null,
            totals: null,
          },
        },
      },
    });
    // A skill's folder is its skill: what a search prints beside the name is often cut there.
    for (const given of ["review", "review/", "review/SKILL.md"]) {
      const h = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["skill", given], h.io), given).toBe(EXIT.ok);
      expect(h.out(), given).toContain("Read the diff.");
      expect(calls.at(-1)?.key, given).toBe(
        `GET ${IN}/skills/one?path=review%2FSKILL.md&cursor=two`,
      );
    }
    // The root's own skill is read by the dot, as the root is everywhere.
    const root = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "."], root.io)).toBe(EXIT.failed);
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/skills/one?path=SKILL.md`);
    // No skill at the path: refused in the skillcdn command's words (ADR-0118), with the path
    // that was read, the reads that find the exact one and the skills there are; nothing of a
    // token, since the pack has just answered its listing.
    const missing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "docs/guide.md"], missing.io)).toBe(EXIT.failed);
    expect(missing.out()).toBe("");
    expect(missing.err()).toBe(
      'skill.not_found: No skill at "docs/guide.md/SKILL.md". Use console skills <folder> or console skills --search for its exact SKILL.md path. Available: review/SKILL.md.\n',
    );
    // No file at the path: the pack's own code and words, as that command prints them.
    const noFile = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "--file", "review/nothing.md"], noFile.io)).toBe(EXIT.failed);
    expect(noFile.out()).toBe("");
    expect(noFile.err()).toBe("file.not_found: No file at that path in this pack.\n");
    // A pack that stops answering between the listing and the read is still the token's to mend.
    const hidden = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "hidden"], hidden.io)).toBe(EXIT.failed);
    expect(hidden.err()).toContain("the project holds no pack token for it");
    expect(hidden.err()).toContain("Nothing is served here to the asker.");
    // --json prints what the console answered, which says the status, and ends as refused too.
    const missingJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "docs/guide.md", "--json"], missingJson.io)).toBe(EXIT.failed);
    expect(JSON.parse(missingJson.out())).toMatchObject({
      status: "not_found",
      refusal: { code: "skill.not_found" },
    });
    // After the listing, how a skill is loaded: the pack's own footer names how a section is
    // read, and a skill read as a file comes without its rules. A search says its next step
    // itself, once, the command that loads what it found (ADR-0179), and nothing of the
    // console's own stands beside it.
    const found = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--search", "review"], found.io)).toBe(EXIT.ok);
    expect(found.out()).toContain("skill: review (review/SKILL.md)");
    expect(found.out()).toContain(
      "\nLoad the one that fits, or go on without one where none does: console skill <its path>\n",
    );
    expect(found.out()).not.toContain(LOAD);
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toContain(`\n${LOAD}\nThe plugins of this console have skills`);
    // What a program takes carries no such line.
    const json = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--search", "review", "--json"], json.io)).toBe(EXIT.ok);
    expect(json.out()).not.toContain("A skill is loaded");
  });

  it("prints a listing longer than one read in pages, each ending with the command that lists the rest (SkillCDN 0.6.2)", async () => {
    // Four hundred skills described in Hangul, three bytes a character: some sixty thousand
    // bytes, more than twice what a host shows of one command. The documents outside them are
    // counted and not listed (SkillCDN 0.6.3), however many there are.
    const skills = Array.from({ length: 400 }, (_, at) => {
      const directory = `skills/skill-${String(at).padStart(3, "0")}`;
      return {
        path: `${directory}/SKILL.md`,
        name: `skill-${at}`,
        directory,
        description: "가".repeat(40),
        warnings: [],
        translations: {},
      };
    });
    const documents = Array.from({ length: 300 }, (_, at) => ({
      path: `docs/page-${String(at).padStart(3, "0")}.md`,
      title: `Page ${at}`,
      summary: "가".repeat(40),
    }));
    const long = {
      ...LISTING,
      counts: { skills: skills.length, documents: documents.length },
      mount: {
        ...MOUNT,
        index: {
          ...MOUNT.index,
          skillCount: skills.length,
          documentCount: documents.length,
          skills,
          documents,
        },
      },
    };
    const { fetch, calls } = fakeConsole({ [`GET ${IN}/skills`]: { body: long } });
    const bytes = (text: string): number => new TextEncoder().encode(text).length;
    const page = async (...more: string[]): Promise<string> => {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["skills", ...more], ran.io), more.join(" ")).toBe(EXIT.ok);
      return ran.out();
    };
    const first = await page();
    // The whole output is one a host shows whole, the console's own lines counted with it.
    expect(bytes(first)).toBeLessThanOrEqual(28_000 + 1);
    // The console's lines stand above the listing here, so that the last line is the command.
    expect(
      first.startsWith("skills at /gh/acme/skills, served by https://skillcdn.test: ready\n"),
    ).toBe(true);
    const numbered = first.indexOf("1. skill: skill-0 (skills/skill-000/SKILL.md)");
    expect(numbered).toBeGreaterThan(0);
    expect(first.indexOf("A skill is loaded, its rules first")).toBeLessThan(numbered);
    expect(first.indexOf("The plugins of this console have skills")).toBeLessThan(numbered);
    // The first page counts what the pack holds, says how many skills are left to the command
    // below it, and leaves the documents to the commands that read them.
    expect(first).toContain("400 skills and 300 documents in acme/skills (commit 0123456):");
    expect(first).toMatch(/\n\d+ skills are outside this page; the command below continues\.\n/);
    expect(first).toContain("The 300 documents outside the skills are not listed here: ");
    const next = /\n\nThe listing goes on: (console skills --cursor (\S+))\n$/.exec(first);
    expect(next, first.slice(-200)).not.toBeNull();
    // Every page from a cursor is the pack's own words alone, within the bound, and the last
    // says that it is the last.
    const seen = [first];
    let cursor = next?.[2];
    while (cursor !== undefined) {
      const more = await page("--cursor", cursor);
      expect(bytes(more)).toBeLessThanOrEqual(28_000 + 1);
      expect(more.startsWith("Continued from the page before. This page lists:\n")).toBe(true);
      expect(more).not.toContain("A skill is loaded");
      seen.push(more);
      cursor = /\n\nThe listing goes on: console skills --cursor (\S+)\n$/.exec(more)?.[1];
      expect(seen.length).toBeLessThan(10);
    }
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.at(-1)?.endsWith("The listing is complete: this was its last page.\n")).toBe(true);
    // No skill is listed twice and none is left out, and no document is listed on any page.
    const listed = seen.join("\n").match(/\d+\. skill: \S+ \((skills\/skill-\d{3}\/SKILL\.md)\)/g);
    expect(listed?.map((line) => line.replace(/^.*\(|\)$/g, ""))).toEqual(
      skills.map((skill) => skill.path),
    );
    expect(seen.join("\n")).not.toContain("docs/page-");
    // One answer of the console for each command: the pages are cut from it here.
    expect(calls.every((call) => call.key === `GET ${IN}/skills`)).toBe(true);
    // The next page is asked as this one was.
    const given = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--project", "web"], given.io)).toBe(EXIT.ok);
    expect(given.out()).toMatch(
      /\nThe listing goes on: console skills --cursor \S+ --project web\n$/,
    );
    // A cursor of another index, or one that is none, is refused in the pack's words.
    for (const wrong of ["12-ffffffffffff", "nonsense", "0-0123456789ab", "9999-0123456789ab"]) {
      const refused = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["skills", "--cursor", wrong], refused.io), wrong).toBe(EXIT.failed);
      expect(refused.out()).toBe("");
      expect(refused.err()).toContain("request.invalid: This continuation does not match");
    }
    // --json is the console's answer, whole, as before.
    const json = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--json"], json.io)).toBe(EXIT.ok);
    expect((JSON.parse(json.out()) as typeof long).mount.index.documents).toHaveLength(300);
    // A length is still a folder's or a search's to take.
    const limited = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--limit", "5"], limited.io)).toBe(EXIT.usage);
    expect(limited.err()).toContain("--limit goes with a folder or with --search");
  });

  it("reads the organization's pack where no project is named, and says whose pack it is (ADR-0113)", async () => {
    const ORG = "/api/v1/workspace/skills";
    const LINE =
      "The organization's pack, since no project is named here: --project <key>, or a directory bound with console use <key>, reads a project's own.\n";
    const pair = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" };
    const { fetch, calls } = fakeConsole({
      [`GET ${ORG}`]: { body: LISTING },
      [`GET ${ORG}/one?path=review%2FSKILL.md`]: { body: PAGE_ONE },
      [`GET ${ORG}/one?path=review%2FSKILL.md&cursor=two`]: { body: PAGE_TWO },
      [`GET ${ORG}/file?path=review%2Fguide.md&limit=24000`]: {
        body: file("review/guide.md", "How to review.", 0, null, 14),
      },
      [`GET ${ORG}/find?query=review&limit=5`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            query: "review",
            path: "",
            items: [],
            diagnostics: [],
            nextCursor: null,
            totals: null,
          },
        },
      },
      [`GET ${ORG}/rows?path=docs%2Fcodes.md&limit=5000`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            path: "docs/codes.md",
            tables: [
              { path: "docs/codes.md", heading: ["Codes"], columns: ["Code"], rows: [["A1"]] },
            ],
            rowCount: 1,
            nextCursor: null,
          },
        },
      },
      // A project is named in another directory: its own pack, as before.
      [`GET ${IN}/skills`]: { body: LISTING },
    });
    // The listing: the line first, then the pack as a project's is listed.
    const listed = harness({
      fetch,
      env: pair,
      skillsDir: "/usr/lib/node_modules/@skillcdn/console/skills/",
    });
    expect(await runCli(["skills"], listed.io)).toBe(EXIT.ok);
    expect(listed.out().startsWith(LINE)).toBe(true);
    expect(listed.out()).toContain(
      "skills at /gh/acme/skills, served by https://skillcdn.test: ready",
    );
    expect(listed.out()).toContain(
      "The console's own skills, for working the board and keeping a desk: /usr/lib/node_modules/@skillcdn/console/skills/",
    );
    // A skill whole, a file and a search, each under the line.
    const loaded = harness({ fetch, env: pair });
    expect(await runCli(["skill", "review/SKILL.md"], loaded.io)).toBe(EXIT.ok);
    expect(loaded.out().startsWith(`${LINE}Skill: review\n`)).toBe(true);
    expect(loaded.out()).toContain("Read the diff.");
    const read = harness({ fetch, env: pair });
    expect(await runCli(["skill", "--file", "review/guide.md"], read.io)).toBe(EXIT.ok);
    expect(read.out().startsWith(LINE)).toBe(true);
    expect(read.out()).toContain("--- content ---\nHow to review.");
    const found = harness({ fetch, env: pair });
    expect(await runCli(["skills", "--search", "review", "--limit", "5"], found.io)).toBe(EXIT.ok);
    expect(found.out().startsWith(LINE)).toBe(true);
    // What a program takes carries no line: the tables as data, and --json.
    const data = harness({ fetch, env: pair });
    expect(await runCli(["skills", "--rows", "docs/codes.md"], data.io)).toBe(EXIT.ok);
    expect(data.out()).toBe("path,heading,Code\r\ndocs/codes.md,Codes,A1\r\n");
    const json = harness({ fetch, env: pair });
    expect(await runCli(["skills", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toMatchObject({ address: "/gh/acme/skills", status: "ready" });
    // Every read went to the workspace's routes, and none to a project's.
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${ORG}`,
      `GET ${ORG}`,
      `GET ${ORG}/one?path=review%2FSKILL.md`,
      `GET ${ORG}/one?path=review%2FSKILL.md&cursor=two`,
      `GET ${ORG}`,
      `GET ${ORG}/file?path=review%2Fguide.md&limit=24000`,
      `GET ${ORG}`,
      `GET ${ORG}/find?query=review&limit=5`,
      `GET ${ORG}`,
      `GET ${ORG}/rows?path=docs%2Fcodes.md&limit=5000`,
      `GET ${ORG}`,
    ]);
    // A project named, by the flag here: its own pack, and no line.
    const named = harness({ fetch, env: pair });
    expect(await runCli(["skills", "--project", "web"], named.io)).toBe(EXIT.ok);
    expect(named.out()).not.toContain("The organization's pack");
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/skills`);
    // A pack that is not served, or whose token went stale, is the workspace's to mend, by an
    // administrator; and no address is the console's to name.
    const refusal = (status: string) =>
      fakeConsole({
        [`GET ${ORG}`]: {
          body: {
            ...LISTING,
            status,
            refusal: null,
            items: [],
            mount: null,
            ...(status === "none" ? { address: null, page: null } : {}),
          },
        },
      }).fetch;
    const hidden = harness({ fetch: refusal("not_found"), env: pair });
    expect(await runCli(["skills"], hidden.io)).toBe(EXIT.failed);
    expect(hidden.out()).toBe("");
    // Whose pack it is comes first on a refusal too.
    expect(hidden.err().startsWith(LINE)).toBe(true);
    expect(hidden.err()).toContain(
      "the organization's pack is private and the workspace holds no SkillCDN token for it (console workspace pack-token --connect, for an administrator)",
    );
    expect(hidden.err()).not.toContain("console project pack-token");
    const stale = harness({ fetch: refusal("token_invalid"), env: pair });
    expect(await runCli(["skill", "review/SKILL.md"], stale.io)).toBe(EXIT.failed);
    expect(stale.err()).toContain(
      "The SkillCDN token the workspace holds no longer works at the deployment: an administrator sets a new one (console workspace pack-token --connect).",
    );
    const none = harness({ fetch: refusal("none"), env: pair });
    expect(await runCli(["skills"], none.io)).toBe(EXIT.failed);
    expect(none.err()).toContain(
      "No skills address: the console names none for the organization's skills, and no project is named here.",
    );
  });

  it("takes the tables and the code blocks of the pack as data: the pages joined, one CSV or the blocks as written, printed or written to a file (ADR-0100)", async () => {
    const table = (path: string, heading: string, rows: string[][]) => ({
      path,
      heading: ["Codes", heading],
      columns: ["Code", "Meaning"],
      rows,
    });
    const rowsPage = (tables: unknown[], rowCount: number, nextCursor: string | null) => ({
      ...AT,
      read: { status: "ready", commit: COMMIT, path: "docs/annex", tables, rowCount, nextCursor },
    });
    const refused = {
      ...AT,
      status: "not_found",
      refusal: {
        code: "file.not_found",
        message: "No Markdown document at that path in this mount, and none under it.",
        sourceUrl: null,
        directories: [],
      },
      read: null,
    };
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}/skills/rows?path=docs%2Fannex&limit=5000`]: {
        body: rowsPage(
          [
            table("docs/annex/codes-1.md", "A to B", [
              ["A1", "Starts"],
              ["B1", 'Says "stop", then stops'],
            ]),
          ],
          2,
          "two",
        ),
      },
      [`GET ${IN}/skills/rows?path=docs%2Fannex&cursor=two&limit=5000`]: {
        body: rowsPage([table("docs/annex/codes-2.md", "C to D", [["C1", "Waits"]])], 1, null),
      },
      [`GET ${IN}/skills/rows?path=docs%2Fannex&heading=C+to+D&limit=5000`]: {
        body: rowsPage([table("docs/annex/codes-2.md", "C to D", [["C1", "Waits"]])], 1, null),
      },
      [`GET ${IN}/skills/rows?path=docs%2Fempty.md&limit=5000`]: { body: rowsPage([], 0, null) },
      [`GET ${IN}/skills/rows?path=nothing&limit=5000`]: { body: refused },
      [`GET ${IN}/skills/rows?path=endless&limit=5000`]: {
        body: rowsPage([table("endless/a.md", "A", [["A1", "Starts"]])], 1, "again"),
      },
      [`GET ${IN}/skills/rows?path=endless&cursor=again&limit=5000`]: {
        body: rowsPage([table("endless/a.md", "A", [["A1", "Starts"]])], 1, "again"),
      },
      [`GET ${IN}/skills/code?limit=500`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            path: "",
            blocks: [
              {
                path: "docs/annex/codes-1.md",
                heading: ["Codes", "A to B"],
                language: "sh",
                text: "machine --start",
              },
              { path: "docs/notes.md", heading: [], language: "", text: "as written\n" },
            ],
            nextCursor: null,
          },
        },
      },
      [`GET ${IN}/skills/code?path=nothing&limit=500`]: { body: refused },
      [`GET ${IN}/skills/browse?path=docs%2Fannex%2Fcodes-1.md`]: {
        body: {
          ...AT,
          read: {
            status: "ready",
            commit: COMMIT,
            path: "docs/annex/codes-1.md",
            outline: {
              path: "docs/annex/codes-1.md",
              size: 400,
              totalLength: 390,
              headings: [],
              truncated: false,
              tables: { count: 1, rows: 2 },
              codeBlocks: 1,
              data: {
                rows: `${IN}/skills/rows?path=docs%2Fannex%2Fcodes-1.md`,
                code: `${IN}/skills/code?path=docs%2Fannex%2Fcodes-1.md`,
              },
            },
            entries: [],
            diagnostics: [],
            nextCursor: null,
          },
        },
      },
    });
    const run = async (args: string[], overrides: Partial<CliIo> = {}) => {
      const h = harness({ fetch, env: SIGNED_IN, ...overrides });
      return { code: await runCli(args, h.io), out: h.out(), err: h.err() };
    };
    // The tables under a folder as one CSV: every page the console answers, joined, a table
    // written in two files coming out under one header, a cell with a comma or a quote quoted.
    const csv = await run(["skills", "--rows", "docs/annex"]);
    expect(csv.code).toBe(EXIT.ok);
    expect(csv.out).toBe(
      [
        "path,heading,Code,Meaning",
        "docs/annex/codes-1.md,Codes > A to B,A1,Starts",
        'docs/annex/codes-1.md,Codes > A to B,B1,"Says ""stop"", then stops"',
        "docs/annex/codes-2.md,Codes > C to D,C1,Waits",
        "",
      ].join("\r\n"),
    );
    expect(calls.map((call) => call.key).filter((key) => key.includes("/rows"))).toEqual([
      `GET ${IN}/skills/rows?path=docs%2Fannex&limit=5000`,
      `GET ${IN}/skills/rows?path=docs%2Fannex&cursor=two&limit=5000`,
    ]);
    // Under a heading; and as the console answered it, the pages joined.
    const under = await run(["skills", "--rows", "docs/annex", "--heading", "C to D"]);
    expect(under.out).toContain("docs/annex/codes-2.md,Codes > C to D,C1,Waits");
    expect(under.out).not.toContain("codes-1.md");
    const json = await run(["skills", "--rows", "docs/annex", "--json"]);
    const parsed = JSON.parse(json.out) as {
      status: string;
      read: { tables: { path: string }[]; rowCount: number; nextCursor: string | null };
    };
    expect(parsed.status).toBe("ready");
    expect(parsed.read.tables.map((one) => one.path)).toEqual([
      "docs/annex/codes-1.md",
      "docs/annex/codes-2.md",
    ]);
    expect(parsed.read.rowCount).toBe(3);
    expect(parsed.read.nextCursor).toBeNull();
    // Written to a file instead, with how much it holds said.
    const written: { path: string; text: string; name: string }[] = [];
    const saved = await run(["skills", "--rows", "docs/annex", "--out", "codes.csv"], {
      writeBytes: async (path, bytes, name) => {
        written.push({ path, text: new TextDecoder().decode(bytes), name });
        return `/work/${path}`;
      },
    });
    expect(saved.code).toBe(EXIT.ok);
    // In the skillcdn command's words (ADR-0118).
    expect(saved.out).toBe("Wrote 3 rows of 2 tables to /work/codes.csv.\n");
    expect(written).toEqual([{ path: "codes.csv", text: csv.out, name: "rows.csv" }]);
    // As an array of rows, each with its file, its section and its cells by column name, as
    // that command's --format json prints them.
    const asJson = await run(["skills", "--rows", "docs/annex", "--format", "json"]);
    expect(asJson.code).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out)).toEqual([
      {
        path: "docs/annex/codes-1.md",
        heading: "Codes > A to B",
        cells: { Code: "A1", Meaning: "Starts" },
      },
      {
        path: "docs/annex/codes-1.md",
        heading: "Codes > A to B",
        cells: { Code: "B1", Meaning: 'Says "stop", then stops' },
      },
      {
        path: "docs/annex/codes-2.md",
        heading: "Codes > C to D",
        cells: { Code: "C1", Meaning: "Waits" },
      },
    ]);
    expect((await run(["skills", "--rows", "docs/annex", "--format", "xml"])).code).toBe(
      EXIT.usage,
    );
    expect((await run(["skills", "--code", "--format", "json"])).code).toBe(EXIT.usage);
    const unwritable = await run(["skills", "--rows", "docs/annex", "--out", "/nowhere/x.csv"]);
    expect(unwritable.code).toBe(EXIT.failed);
    expect(unwritable.err).toContain("The file could not be written at /nowhere/x.csv.");
    // The code blocks of the whole pack, as written, each under a line that says where it stands.
    const code = await run(["skills", "--code"]);
    expect(code.code).toBe(EXIT.ok);
    // Printed as the skillcdn command prints them: the line that names a block closed as it opens.
    expect(code.out).toBe(
      "--- docs/annex/codes-1.md > Codes > A to B (sh) ---\nmachine --start\n\n--- docs/notes.md ---\nas written\n\n",
    );
    // --grep keeps the blocks whose text matches, a regular expression run on this machine.
    const kept = await run(["skills", "--code", "--grep", "^machine"]);
    expect(kept.out).toBe("--- docs/annex/codes-1.md > Codes > A to B (sh) ---\nmachine --start\n");
    const unkept = await run(["skills", "--code", "--grep", "("]);
    expect(unkept.code).toBe(EXIT.usage);
    expect(unkept.err).toContain("--grep takes a regular expression");
    expect((await run(["skills", "--rows", "docs/annex", "--grep", "x"])).code).toBe(EXIT.usage);
    // No table is a CSV of its header alone, as the skillcdn command prints it, which a
    // program takes as it is; a line beside it, on standard error, says that there is none.
    const empty = await run(["skills", "--rows", "docs/empty.md"]);
    expect(empty.code).toBe(EXIT.ok);
    expect(empty.out).toBe("path,heading\r\n");
    expect(empty.err).toBe("No tables in docs/empty.md.\n");
    // What the pack refuses fails, on standard error, so that a file a program takes is never
    // a refusal; and so does a read that does not reach its end.
    for (const what of ["--rows", "--code"]) {
      const missing = await run(["skills", what, "nothing"]);
      expect(missing.code, what).toBe(EXIT.failed);
      expect(missing.out).toBe("");
      // The pack's own code and words, as the skillcdn command prints a refusal.
      expect(missing.err).toBe(
        "file.not_found: No Markdown document at that path in this mount, and none under it.\n",
      );
    }
    const endless = await run(["skills", "--rows", "endless"]);
    expect(endless.code).toBe(EXIT.failed);
    expect(endless.out).toBe("");
    expect(endless.err).toContain(
      "invalid_response: The tables under endless are more than the command reads at once (64 pages): name a folder or a file under it.",
    );
    // A document's outline names the two reads as commands; --json keeps what the console said.
    const outlined = await run(["skills", "docs/annex/codes-1.md"]);
    expect(outlined.out).toContain(
      "Tables: 1 with 2 rows; as data: console skills --rows docs/annex/codes-1.md",
    );
    expect(outlined.out).toContain(
      "Code blocks: 1; as data: console skills --code docs/annex/codes-1.md",
    );
    const outline = await run(["skills", "docs/annex/codes-1.md", "--json"]);
    expect(
      (JSON.parse(outline.out) as { read: { outline: { data: unknown } } }).read.outline.data,
    ).toEqual({
      rows: `${IN}/skills/rows?path=docs%2Fannex%2Fcodes-1.md`,
      code: `${IN}/skills/code?path=docs%2Fannex%2Fcodes-1.md`,
    });
    // One of the two, without a search, and the flags of theirs with them.
    for (const args of [
      ["skills", "--rows", "--code", "docs"],
      ["skills", "--rows", "docs", "--search", "codes"],
      ["skills", "--code", "docs", "--limit", "5"],
      ["skills", "docs", "--heading", "Codes"],
      ["skills", "docs", "--out", "codes.csv"],
      ["skills", "--rows", "docs", "more"],
    ]) {
      expect((await run(args)).code, args.join(" ")).toBe(EXIT.usage);
    }
  });

  /** A page of a long skill: `length` characters of one letter, and the cursor of the next page, or the end. */
  const longPage = (letter: string, length: number, nextCursor: string | null) => ({
    ...AT,
    read: {
      status: "ready",
      commit: COMMIT,
      skill: {
        ...SKILL,
        ruleChain:
          letter === "a" ? [{ path: "SKILLCDN.md", body: "Be kind.", truncated: false }] : [],
        rules: { path: "SKILLCDN.md", body: "Be kind.", truncated: false },
        body: `${letter.repeat(length)}\n`,
        complete: nextCursor === null,
        nextCursor,
      },
    },
  });

  it("prints how many pages of a skill follow a part, where the pack counts them, and that the last part is the last, in the skillcdn command's words", async () => {
    // Five pages of twelve thousand characters, two a part, and the pack says of each page how
    // many follow it, as one of SkillCDN 0.6.1 does.
    const page = (letter: string, nextCursor: string | null, pagesLeft: number) => {
      const answer = longPage(letter, 12_000, nextCursor);
      return { ...answer, read: { ...answer.read, skill: { ...answer.read.skill, pagesLeft } } };
    };
    const ONE = "/skills/one?path=review%2FSKILL.md";
    const { fetch } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}${ONE}`]: { body: page("a", "two", 4) },
      [`GET ${IN}${ONE}&cursor=two`]: { body: page("b", "three", 3) },
      [`GET ${IN}${ONE}&cursor=three`]: { body: page("c", "four", 2) },
      [`GET ${IN}${ONE}&cursor=four`]: { body: page("d", "five", 1) },
      [`GET ${IN}${ONE}&cursor=five`]: { body: page("e", null, 0) },
    });
    const part = async (cursor?: string): Promise<string> => {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(
        await runCli(
          ["skill", "review", ...(cursor === undefined ? [] : ["--cursor", cursor])],
          ran.io,
        ),
      ).toBe(EXIT.ok);
      return ran.out();
    };
    // The first part holds two pages: what follows it is what follows its second page, and
    // not the page that was asked for to know that it did not fit.
    const first = await part();
    expect(endsWithNext(first, "console skill review --cursor three")).toBe(true);
    expect(first).toContain("3 more pages follow this part");
    const second = await part("three");
    expect(endsWithNext(second, "console skill review --cursor five")).toBe(true);
    expect(second).toContain("1 more page follows this part");
    // The last part says that it is: the end is said, and not only what is missing.
    const last = await part("five");
    expect(last).toContain("e".repeat(12_000));
    expect(last.endsWith(`\n\n${LAST_PART}${noteLine("review")}`)).toBe(true);
    expect(last).not.toContain("This part ends before");
    expect(last).not.toContain("more page");
    // The words are said once, by the library: the console's own sentence after them is gone.
    for (const printed of [first, second, last]) {
      expect(printed).not.toContain("This part stops in the middle");
      expect(printed).not.toContain("The skill is complete: this was its last part.");
    }
  });

  it("ends a skill of several pages that prints whole with none of a part's words", async () => {
    // Three pages that fit together in what a host shows whole. The library tries the first two
    // before it has the third, and asks for the line that would read on from them: a line that
    // is then not printed, and that the command once took for a part that goes on.
    const page = (letter: string, nextCursor: string | null) => longPage(letter, 6_000, nextCursor);
    const ONE = "/skills/one?path=review%2FSKILL.md";
    const { fetch } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}${ONE}`]: { body: page("a", "two") },
      [`GET ${IN}${ONE}&cursor=two`]: { body: page("b", "three") },
      [`GET ${IN}${ONE}&cursor=three`]: { body: page("c", null) },
    });
    const whole = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "review"], whole.io)).toBe(EXIT.ok);
    const printed = whole.out();
    expect(printed).toContain("a".repeat(6_000));
    expect(printed).toContain("c".repeat(6_000));
    expect(printed).not.toContain("This part ends before");
    expect(printed).not.toContain("Skill context is incomplete");
    // Read in one command, it is whole as any short skill is, and says nothing of parts.
    expect(printed).not.toContain("this was its last part");
  });

  it("prints a long skill in parts a host shows whole, each ending with the command that reads the next (ADR-0124)", async () => {
    // Three pages of twelve thousand characters each: two fit in what a host shows whole, the
    // third does not.
    const page = (letter: string, nextCursor: string | null) =>
      longPage(letter, 12_000, nextCursor);
    const ONE = "/skills/one?path=review%2FSKILL.md";
    const table = (root: string) => ({
      [`GET ${root}${ONE}`]: { body: page("a", "two") },
      [`GET ${root}${ONE}&cursor=two`]: { body: page("b", "three") },
      [`GET ${root}${ONE}&cursor=three`]: { body: page("c", null) },
    });
    const { fetch, calls } = fakeConsole({ [`GET ${IN}/skills`]: { body: LISTING }, ...table(IN) });
    const first = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "review"], first.io)).toBe(EXIT.ok);
    const part = first.out();
    // The first part: as many pages as fit, said to be incomplete at its head, and the command
    // that reads the next as its last line, with the skill as it was named.
    expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(28_000 + 1);
    expect(part).toContain(
      "Skill context is incomplete. Read the next part before using it: console skill review --cursor three",
    );
    expect(part).toContain("a".repeat(12_000));
    expect(part).toContain("b".repeat(12_000));
    expect(part).not.toContain("ccc");
    expect(endsWithNext(part, "console skill review --cursor three")).toBe(true);
    // The page that did not fit was asked for, to know it, and is asked again with its part.
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/skills`,
      `GET ${IN}${ONE}`,
      `GET ${IN}${ONE}&cursor=two`,
      `GET ${IN}${ONE}&cursor=three`,
    ]);
    // The next part, from the cursor: the rest, and nothing more to read.
    const second = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "review", "--cursor", "three"], second.io)).toBe(EXIT.ok);
    expect(second.out()).toContain("c".repeat(12_000));
    expect(second.out()).not.toContain("aaa");
    expect(second.out()).not.toContain("This part ends before");
    expect(second.out()).not.toContain("Skill context is incomplete");
    expect(second.out().endsWith(`${LAST_PART}${noteLine("review")}`)).toBe(true);
    // A part that is not the last ends with the command for the next, and names no note.
    expect(part).not.toContain("console skill note");
    // The next part is asked as this one was: the project, the console and the account as given.
    const given = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "review/SKILL.md", "--project", "web"], given.io)).toBe(EXIT.ok);
    expect(
      endsWithNext(given.out(), "console skill review/SKILL.md --cursor three --project web"),
    ).toBe(true);
    // --json is the console's answer with the skill whole in it, as the skillcdn command's is.
    const json = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "review", "--json"], json.io)).toBe(EXIT.ok);
    const whole = JSON.parse(json.out()) as {
      status: string;
      read: { skill: { body: string; complete: boolean } };
    };
    expect(whole.status).toBe("ready");
    expect(whole.read.skill.body).toBe(
      `${"a".repeat(12_000)}\n${"b".repeat(12_000)}\n${"c".repeat(12_000)}\n`,
    );
    expect(whole.read.skill.complete).toBe(true);
    expect(json.out()).not.toContain("console skill note");
    // The note is left as the skill was loaded: where the pack is read goes with its command.
    const lastGiven = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["skill", "review/SKILL.md", "--cursor", "three", "--project", "web"],
        lastGiven.io,
      ),
    ).toBe(EXIT.ok);
    expect(lastGiven.out().endsWith(`${LAST_PART}${noteLine("review", " --project web")}`)).toBe(
      true,
    );
    // A cursor goes with a skill; a file reads on from an offset.
    const mixed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "--file", "review/guide.md", "--cursor", "two"], mixed.io)).toBe(
      EXIT.usage,
    );
    expect(mixed.err()).toContain("--cursor reads the next part of a skill");
    // The organization's pack: the part under its line, and the next asked the same way.
    const ORG = "/api/v1/workspace/skills";
    const organization = fakeConsole({
      [`GET ${ORG}`]: { body: LISTING },
      [`GET ${ORG}/one?path=review%2FSKILL.md`]: { body: page("a", "two") },
      [`GET ${ORG}/one?path=review%2FSKILL.md&cursor=two`]: { body: page("b", "three") },
      [`GET ${ORG}/one?path=review%2FSKILL.md&cursor=three`]: { body: page("c", null) },
    });
    const unbound = harness({
      fetch: organization.fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
    });
    expect(await runCli(["skill", "review"], unbound.io)).toBe(EXIT.ok);
    expect(
      unbound.out().startsWith("The organization's pack, since no project is named here"),
    ).toBe(true);
    expect(endsWithNext(unbound.out(), "console skill review --cursor three")).toBe(true);
    // The line the console prints above the part is counted with it: the whole stays one a host shows whole.
    expect(new TextEncoder().encode(unbound.out()).length).toBeLessThanOrEqual(28_000 + 1);
    // A plugin's pack is read with the plugin's own commands, and its parts name them.
    const PLUGIN = "/api/v1/plugins/hello";
    const plugin = fakeConsole({
      [`GET ${PLUGIN}/skills`]: { body: LISTING },
      ...table(PLUGIN),
      [`GET ${PLUGIN}/skills/one?path=nothing%2FSKILL.md`]: {
        body: {
          ...AT,
          status: "not_found",
          refusal: {
            code: "skill.not_found",
            message: "No skill at that SKILL.md path.",
            sourceUrl: null,
            directories: [],
          },
          read: null,
        },
      },
    });
    const ofPlugin = harness({ fetch: plugin.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "skill", "review"], ofPlugin.io)).toBe(EXIT.ok);
    expect(ofPlugin.out()).toContain("readable with console plugin hello skill --file");
    expect(endsWithNext(ofPlugin.out(), "console plugin hello skill review --cursor three")).toBe(
      true,
    );
    const rest = harness({ fetch: plugin.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "skill", "review", "--cursor", "three"], rest.io)).toBe(
      EXIT.ok,
    );
    expect(rest.out()).toContain("c".repeat(12_000));
    // A plugin's pack is its package's: nobody of the organization keeps it, and no note is named.
    expect(rest.out().endsWith(LAST_PART)).toBe(true);
    const missing = harness({ fetch: plugin.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "skill", "nothing"], missing.io)).toBe(EXIT.failed);
    expect(missing.err()).toBe(
      'skill.not_found: No skill at "nothing/SKILL.md". Use console plugin hello skills <folder> or console plugin hello skills --search for its exact SKILL.md path. Available: review/SKILL.md.\n',
    );
  });

  it("names a skill's own folder by the command that lists it, where the skill does not list every file (SkillCDN 0.6.3)", async () => {
    // A skill whose files are more than it lists: the line that says where the rest are is one
    // a shell runs, in the commands of the pack that was read, asked as the skill was.
    const cut = (directory: string) => ({
      ...AT,
      read: {
        status: "ready",
        commit: COMMIT,
        skill: {
          ...SKILL,
          path: directory === "" ? "SKILL.md" : `${directory}/SKILL.md`,
          directory,
          ruleChain: [],
          references: [],
          body: "Read the diff.",
          files: [`${directory === "" ? "" : `${directory}/`}guide.md`],
          filesTruncated: true,
          complete: true,
          nextCursor: null,
        },
      },
    });
    const one = (path: string) => `/skills/one?${new URLSearchParams({ path })}`;
    const PLUGIN = "/api/v1/plugins/hello";
    const { fetch } = fakeConsole({
      [`GET ${IN}/skills`]: { body: LISTING },
      [`GET ${IN}${one("review/SKILL.md")}`]: { body: cut("review") },
      [`GET ${IN}${one("SKILL.md")}`]: { body: cut("") },
      [`GET ${IN}${one("it's here/SKILL.md")}`]: { body: cut("it's here") },
      [`GET ${IN}${one("it's $here/SKILL.md")}`]: { body: cut("it's $here") },
      [`GET ${PLUGIN}/skills`]: { body: LISTING },
      [`GET ${PLUGIN}${one("review/SKILL.md")}`]: { body: cut("review") },
    });
    const folderLine = async (...args: string[]): Promise<string> => {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, ran.io), args.join(" ")).toBe(EXIT.ok);
      const line = /\n- \.\.\. \((.*) for all supporting files\)\n/.exec(ran.out());
      expect(line, ran.out()).not.toBeNull();
      // Never the call of a tool, which a reader of a command cannot run.
      expect(ran.out()).not.toContain('{"path"');
      expect(ran.out()).not.toContain("<folder>");
      return line?.[1] ?? "";
    };
    expect(await folderLine("skill", "review")).toBe("console skills review");
    // The root is the dot: the command without a folder is the listing.
    expect(await folderLine("skill", "SKILL.md")).toBe("console skills .");
    // Where the pack is read is said again, and a plugin's pack is listed by the plugin's command.
    expect(await folderLine("skill", "review", "--project", "web")).toBe(
      "console skills review --project web",
    );
    expect(await folderLine("plugin", "hello", "skill", "review")).toBe(
      "console plugin hello skills review",
    );
    // A folder spelled for both shells, and words in place of a line where no spelling serves both.
    expect(await folderLine("skill", "it's here")).toBe('console skills "it\'s here"');
    // The words are the skillcdn command's own, so that both commands say the same (ADR-0186).
    expect(await folderLine("skill", "it's $here")).toBe(
      lineWithout("console skills", "this skill's folder,"),
    );
    expect(lineWithout("console skills", "this skill's folder,")).toBe(
      "console skills with this skill's folder, quoted for your shell (no line is printed to run: a word of it has no one spelling that bash, zsh and PowerShell all take whole)",
    );
  });

  it("spells the command that reads the next part so that bash and PowerShell run it as it is, or prints none where no spelling serves both", async () => {
    const page = (letter: string, nextCursor: string | null) =>
      longPage(letter, 12_000, nextCursor);
    const partOf = async (path: string, more: readonly string[] = []) => {
      const one = (cursor?: string) =>
        `GET ${IN}/skills/one?${new URLSearchParams(cursor === undefined ? { path } : { path, cursor })}`;
      const { fetch } = fakeConsole({
        [`GET ${IN}/skills`]: { body: LISTING },
        [one()]: { body: page("a", "two") },
        [one("two")]: { body: page("b", "three") },
        [one("three")]: { body: page("c", null) },
      });
      const run = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["skill", path, ...more], run.io), path).toBe(EXIT.ok);
      // The command that reads the next part is the last line printed, alone on it.
      const out = run.out().trimEnd();
      return out.slice(out.lastIndexOf("\n") + 1);
    };
    // `$`, a backtick and parentheses, which bash and PowerShell expand inside double quotes,
    // and a space: in single quotes, inside which neither reads anything.
    expect(await partOf("skills/$(x) `y` $HOME/SKILL.md")).toBe(
      "console skill 'skills/$(x) `y` $HOME/SKILL.md' --cursor three",
    );
    // A single quote: in double quotes, where nothing else in the path is read by either.
    expect(await partOf("skills/it's (draft)/SKILL.md")).toBe(
      `console skill "skills/it's (draft)/SKILL.md" --cursor three`,
    );
    // The flags that say where the pack is read are spelled the same way.
    expect(await partOf("review/SKILL.md", ["--project", "web", "--account", "it's me"])).toBe(
      `console skill review/SKILL.md --cursor three --project web --account "it's me"`,
    );
    // A single quote with `$`: no one spelling keeps it whole in both, so no line is printed,
    // and the next part is still said, with why.
    const none = await partOf("skills/it's $(x)/SKILL.md");
    expect(none).toBe(readOnWithoutLine("three"));
    expect(none).toBe(
      "the command you ran, with --cursor three in place of any it had, each word quoted for your shell. No line is printed to run: a word of it has no one spelling that bash, zsh and PowerShell all take whole.",
    );
  });

  it("connects the pack with a code a person approves at SkillCDN, printing the page and the code and waiting", async () => {
    const started = {
      code: "ABCD-EFGH",
      url: "https://skillcdn.test/connect/ABCD-EFGH",
      expiresAt: WHEN,
      intervalSeconds: 1,
    };
    const { fetch, calls } = fakeConsole({
      [`POST ${IN}/pack-token/connect`]: { status: 201, body: started },
      [`POST ${IN}/pack-token/connect/claim`]: [
        { body: { status: "pending", ...started } },
        { body: { status: "connected", project: { ...PROJECT, packToken: { setAt: WHEN } } } },
      ],
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "pack-token", "web", "--connect"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("the code ABCD-EFGH");
    expect(h.out()).toContain("https://skillcdn.test/connect/ABCD-EFGH");
    expect(h.out()).toContain("Connected.");
    expect(h.out()).toContain("pack token: set");
    expect(calls.filter((call) => call.key === `POST ${IN}/pack-token/connect/claim`)).toHaveLength(
      2,
    );
    const declined = harness({
      fetch: fakeConsole({
        [`POST ${IN}/pack-token/connect`]: { status: 201, body: started },
        [`POST ${IN}/pack-token/connect/claim`]: { body: { status: "ended", reason: "declined" } },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["project", "pack-token", "web", "--connect"], declined.io)).toBe(
      EXIT.failed,
    );
    expect(declined.err()).toContain("declined");
    const both = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "pack-token", "web", "--connect", "--stdin"], both.io)).toBe(
      EXIT.usage,
    );
  });

  it("gives the project its pack token from standard input and never an argument, and takes it away", async () => {
    const { fetch, calls } = fakeConsole({
      [`PUT ${IN}/pack-token`]: { body: { ...PROJECT, packToken: { setAt: WHEN } } },
      [`DELETE ${IN}/pack-token`]: { body: PROJECT },
    });
    const h = harness({ fetch, env: SIGNED_IN, readStdin: async () => "scdn_repo_secret\n" });
    expect(await runCli(["project", "pack-token", "web", "--stdin"], h.io)).toBe(EXIT.ok);
    expect(calls[0]?.key).toBe(`PUT ${IN}/pack-token`);
    expect(calls[0]?.body).toEqual({ token: "scdn_repo_secret" });
    expect(h.out()).toContain(`pack token: set ${WHEN}`);
    expect(h.out()).not.toContain("scdn_repo_secret");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "pack-token", "web", "--remove"], removed.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`DELETE ${IN}/pack-token`);
    expect(removed.out()).toContain("pack token: none");
    const neither = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "pack-token", "web"], neither.io)).toBe(EXIT.usage);
    const empty = harness({ fetch, env: SIGNED_IN, readStdin: async () => "\n" });
    expect(await runCli(["project", "pack-token", "web", "--stdin"], empty.io)).toBe(EXIT.failed);
    expect(empty.err()).toContain("No token was given");
  });
});

describe("the notes on the pack, and who keeps it (ADR-0178)", () => {
  const MIRA = {
    ...PERSON,
    id: "0199c4d8-0000-7000-8000-0000000000a1",
    login: "acme-mira",
    kind: "agent",
    handle: "mira",
  };
  const NOTE = {
    id: "0199c4d8-0000-7000-8000-0000000000b1",
    pack: "/gh/acme/skills",
    path: "review",
    body: "Its second step names a flag the tool no longer has.\nThe run guessed the new one.",
    state: "open",
    by: PERSON,
    agent: "Claude Code on laptop",
    project: "web",
    at: WHEN,
    outcome: null,
    deciders: [PERSON],
    plugin: null,
    outcomeBy: null,
    outcomeAgent: null,
    outcomeAt: null,
    files: [],
    closedBy: null,
    closedAgent: null,
    closedAt: null,
  };
  const GAP = {
    ...NOTE,
    id: "0199c4d8-0000-7000-8000-0000000000b2",
    path: null,
    body: 'A press release for a launch; searched "press release launch".',
    agent: null,
    project: null,
  };
  const SKILLS_DIR = "/usr/lib/node_modules/@skillcdn/console/skills/";

  it("leaves a note on a skill, by its folder, from the project the command works in", async () => {
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/pack-notes": [
        ...Array.from({ length: 5 }, () => ({
          status: 201,
          body: { note: NOTE, kept: true, keeper: MIRA },
        })),
        { status: 201, body: { note: GAP, kept: false, keeper: null } },
        // A keeper the console does not name to this member, who may not see them (ADR-0035).
        { status: 201, body: { note: NOTE, kept: true, keeper: null } },
      ],
    });
    const left = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "skill",
          "note",
          "./review/SKILL.md",
          "  Its second step names a flag the tool no longer has. ",
        ],
        left.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls[0]?.body).toEqual({
      path: "review",
      body: "Its second step names a flag the tool no longer has.",
      project: "web",
    });
    expect(left.out()).toBe(
      `Noted on review (note ${NOTE.id}), for @mira, who keeps the organization's skills.\n`,
    );
    // A skill at the pack's root is called as its load's own line calls it, and a page as written.
    for (const [given, kept] of [
      ["SKILL.md", "."],
      [".", "."],
      ["skill://gh/acme/skills/review/SKILL.md", "review"],
      ["docs/pack/jobs.md/", "docs/pack/jobs.md"],
    ] as const) {
      const one = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["skill", "note", given, "It names no look-alike."], one.io)).toBe(
        EXIT.ok,
      );
      expect(calls.at(-1)?.body).toMatchObject({ path: kept });
    }
    // A job no skill fit, read from standard input, where no project is named; and nobody keeps the skills.
    const gap = harness({
      fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
      readStdin: async () => `${GAP.body}\n`,
    });
    expect(await runCli(["skill", "note", "--none", "-"], gap.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ body: GAP.body });
    expect(gap.out()).toContain(`Noted that no skill fit (note ${GAP.id}). Nobody keeps`);
    expect(gap.out()).toContain("where you report this work, say that a note waits");
    // Someone keeps the skills whom this member is not told: said as that, never as nobody.
    const unnamed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "note", "review", "It names no look-alike."], unnamed.io)).toBe(
      EXIT.ok,
    );
    expect(unnamed.out()).toBe(
      `Noted on review (note ${NOTE.id}), for the member who keeps the organization's skills.\n`,
    );
  });

  it("refuses a note that says nothing, too much, or names nothing, and sends none", async () => {
    const { fetch, calls } = fakeConsole({});
    // Alone, the form was the load of a skill whose folder is called note: the sentence says how that is loaded.
    // A note is on a path of the pack: one that climbs out of it, or is no path, is refused
    // with what to say instead.
    for (const given of [
      "../../etc/passwd",
      "review/../../x",
      "docs\\guide.md",
      "docs//guide.md",
    ]) {
      const astray = harness({ fetch, env: SIGNED_IN });
      expect(
        await runCli(["skill", "note", given, "It names no look-alike."], astray.io),
        given,
      ).toBe(EXIT.usage);
      expect(astray.err(), given).toContain(
        `Not a path of the pack: ${given}. Say the skill's folder or the page's path from the pack's root, as console skills lists it`,
      );
    }
    const alone = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "note"], alone.io)).toBe(EXIT.usage);
    expect(alone.err()).toContain(
      "a skill in a folder called note is loaded by its file: console skill note/SKILL.md",
    );
    for (const words of [
      ["skill", "note"],
      ["skill", "note", "review"],
      ["skill", "note", "review", "   "],
      ["skill", "note", "review", "x".repeat(1201)],
      ["skill", "note", "/", "fine"],
      ["skill", "note", "--none"],
      ["skill", "note", "--none", "review", "fine"],
      ["skill", "note", "not-an-id", "--done", "fine"],
      ["skill", "note", NOTE.id, "--done", "fine", "--drop", "fine"],
      ["skill", "note", NOTE.id, "--done", " "],
      ["skill", "note", "--done", "fine"],
    ]) {
      const refused = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(words, refused.io), words.join(" ")).toBe(EXIT.usage);
      expect(refused.err(), words.join(" ")).toContain("console help skill note");
    }
    expect(calls).toEqual([]);
  });

  it("closes a note with what became of it, and says the console's refusal", async () => {
    const { fetch, calls } = fakeConsole({
      [`POST /api/v1/pack-notes/${NOTE.id}/close`]: [
        {
          body: {
            ...NOTE,
            state: "done",
            outcome: "The step names the flag by how the tool lists it, version 1.3.",
            closedBy: MIRA,
            closedAt: WHEN,
          },
        },
        {
          status: 409,
          body: { error: { code: "note.closed", message: "the note is closed already" } },
        },
      ],
    });
    const done = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "skill",
          "note",
          NOTE.id,
          "--done",
          "The step names the flag by how the tool lists it, version 1.3.",
        ],
        done.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls[0]?.body).toEqual({
      state: "done",
      outcome: "The step names the flag by how the tool lists it, version 1.3.",
    });
    expect(done.out()).toBe(
      `Note ${NOTE.id} is done: The step names the flag by how the tool lists it, version 1.3.\n`,
    );
    const again = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "note", NOTE.id, "--drop", "Fits one run."], again.io)).toBe(
      EXIT.failed,
    );
    expect(calls[1]?.body).toEqual({ state: "dropped", outcome: "Fits one run." });
    expect(again.err()).toContain("note.closed");
  });

  it("lists everyone's notes to whoever keeps the skills, under each skill, with what a keeper reads next", async () => {
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/pack-notes?state=open&limit=50&offset=0": {
        body: {
          items: [GAP, NOTE],
          open: 2,
          everyones: true,
          kept: true,
          keeper: MIRA,
          roundAt: "03:00",
        },
      },
      // Where people see those they share a project with: a note by a member the keeper may
      // not see names nobody, and a keeper a member may not see is a member and no more.
      "GET /api/v1/pack-notes?state=open&limit=50&offset=7": {
        body: {
          items: [{ ...NOTE, by: null, agent: null, project: null }],
          open: 1,
          everyones: false,
          kept: true,
          keeper: null,
          roundAt: "03:00",
        },
      },
      "GET /api/v1/pack-notes?state=all&mine=true&path=review&limit=2&offset=4": {
        body: {
          items: [{ ...NOTE, state: "dropped", outcome: "Read it again: it says so." }, NOTE],
          open: 1,
          everyones: false,
          kept: false,
          keeper: null,
          roundAt: null,
        },
      },
      "GET /api/v1/pack-notes?state=open&mine=true&limit=50&offset=0": {
        body: {
          items: [],
          open: 0,
          everyones: false,
          kept: true,
          keeper: MIRA,
          roundAt: "03:00",
        },
      },
    });
    const kept = harness({ fetch, env: SIGNED_IN, skillsDir: SKILLS_DIR });
    expect(await runCli(["skills", "--notes"], kept.io)).toBe(EXIT.ok);
    expect(kept.out()).toBe(
      [
        "Notes on the skills, everyone's: 2 open; kept by @mira.",
        "review  (1)",
        `  ${NOTE.id}  2026-10-09  alice through Claude Code on laptop, from web`,
        "    Its second step names a flag the tool no longer has.",
        "    The run guessed the new one.",
        "No skill fit  (1)",
        `  ${GAP.id}  2026-10-09  alice`,
        `    ${GAP.body}`,
        'Close one with what became of it: console skill note <id> --done "<what changed, and where>", or --drop "<why nothing was>".',
        `How the skills are kept, and what stays a person's, is the skill keeping-the-pack, shipped with this command: ${SKILLS_DIR}keeping-the-pack/SKILL.md`,
        "",
      ].join("\n"),
    );
    // Anyone else reads their own: with the closed ones, under a path, a page at a time.
    const own = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "skills",
          "--notes",
          "review/SKILL.md",
          "--all",
          "--mine",
          "--limit",
          "2",
          "--offset",
          "4",
        ],
        own.io,
      ),
    ).toBe(EXIT.ok);
    expect(own.out()).toContain(
      "Notes on the skills, your own: 1 open; nobody keeps the organization's skills, so they wait for the administrators.",
    );
    expect(own.out()).toContain("from web  dropped\n");
    expect(own.out()).toContain("    -> Read it again: it says so.\n");
    expect(own.out()).toContain("Take one back: console skill note <id> --drop");
    expect(own.out().endsWith("... more: --offset 6\n")).toBe(true);
    expect(own.out()).not.toContain("keeping-the-pack");
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--notes", "--mine"], none.io)).toBe(EXIT.ok);
    expect(none.out()).toBe(
      "Notes on the skills, your own: 0 open; kept by @mira.\nNone is open here.\n",
    );
    const narrowed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["skills", "--notes", "--offset", "7"], narrowed.io)).toBe(EXIT.ok);
    expect(narrowed.out()).toContain("Notes on the skills, your own: 1 open; kept by a member.\n");
    expect(narrowed.out()).toContain(`  ${NOTE.id}  2026-10-09  a member\n`);
    // It reads nothing of the pack, and takes no flag of a read.
    expect(calls.every((call) => call.key.startsWith("GET /api/v1/pack-notes"))).toBe(true);
    for (const words of [
      ["skills", "--notes", "--search", "review"],
      ["skills", "--notes", "--kinds"],
      ["skills", "--notes", "a", "b"],
      ["skills", "--notes", "--limit", "0"],
      ["skills", "--all"],
      ["skills", "--offset", "3"],
    ]) {
      const refused = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(words, refused.io), words.join(" ")).toBe(EXIT.usage);
      expect(refused.err(), words.join(" ")).toMatch(/--notes|console help skills notes/);
    }
  });

  it("says who keeps the organization's skills, and lets an administrator name them and the hour of their round", async () => {
    const kept = {
      ...ME.workspace,
      skills: { ...ME.workspace.skills, keeperId: MIRA.id, roundAt: "03:00" },
    };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": [
        {
          body: {
            ...ME,
            workspace: {
              ...ME.workspace,
              skills: { ...ME.workspace.skills, keeperId: null, roundAt: "03:00" },
            },
          },
        },
        { body: ME },
      ],
      "GET /api/v1/people": { body: { items: [PERSON, MIRA], listed: [], organization: null } },
      "GET /api/v1/people?login=%40mira": {
        body: { items: [MIRA], listed: [], organization: null },
      },
      "PATCH /api/v1/workspace": [
        { body: kept },
        { body: { ...kept, skills: { ...kept.skills, roundAt: null } } },
        { body: { ...kept, skills: { ...kept.skills, keeperId: null } } },
      ],
    });
    const nobody = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace"], nobody.io)).toBe(EXIT.ok);
    expect(nobody.out()).toContain(
      "skills kept by: nobody  (the notes on the skills wait for the administrators: console skills --notes; console workspace pack-keeper <member> names a keeper)",
    );
    // A member who may not see the keeper is answered nothing of it, and the line is left out.
    const before = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace"], before.io)).toBe(EXIT.ok);
    expect(before.out()).not.toContain("skills kept by");
    const named = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "pack-keeper", "@mira", "--round", "03:00"], named.io)).toBe(
      EXIT.ok,
    );
    expect(calls.findLast((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      packKeeperId: MIRA.id,
      packRoundAt: "03:00",
    });
    expect(named.out()).toContain(
      "skills kept by: @mira  (the notes on the skills wait for them: console skills --notes; an agent account that keeps them is woken for its round at 03:00, while a note is open)",
    );
    const noRound = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "pack-keeper", "--round", "none"], noRound.io)).toBe(EXIT.ok);
    expect(calls.findLast((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      packRoundAt: null,
    });
    expect(noRound.out()).toContain("no round is kept");
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "pack-keeper", "none"], none.io)).toBe(EXIT.ok);
    expect(calls.findLast((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      packKeeperId: null,
    });
    for (const words of [
      ["workspace", "pack-keeper"],
      ["workspace", "pack-keeper", "mira", "bob"],
      ["workspace", "pack-keeper", "--round", "3am"],
      ["workspace", "pack-keeper", "--round", "24:00"],
    ]) {
      const refused = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(words, refused.io), words.join(" ")).toBe(EXIT.usage);
    }
  });

  it("says that the keeper is out, and whom the notes wait for meanwhile", async () => {
    const { fetch } = fakeConsole({
      "GET /api/v1/me": {
        body: {
          ...ME,
          workspace: {
            ...ME.workspace,
            skills: { ...ME.workspace.skills, keeperId: MIRA.id, roundAt: "03:00" },
          },
        },
      },
      "GET /api/v1/people": {
        body: {
          items: [PERSON, { ...MIRA, status: "deactivated" }],
          listed: [],
          organization: null,
        },
      },
    });
    const away = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace"], away.io)).toBe(EXIT.ok);
    expect(away.out()).toContain(
      "skills kept by: @mira, who is out  (the notes on the skills wait for the administrators until they are back: console skills --notes; console workspace pack-keeper <member> names another)",
    );
  });
});
