import { describe, expect, it } from "vitest";
import { EXIT } from "./cli.js";
import { ME, PERSON, RULES, RULES_DOC, RULES_PAGE, TASK, WHEN } from "./testing/board.js";
import { fakeConsole, IN, refusalOf, UNBOUND } from "./testing/cli.js";

// A project's pages and its rules, on the command line.

describe("the console command", () => {
  it("reads the rules as they are for the person: {language} filled with the language they read in", async () => {
    const ruled = {
      ...RULES,
      // The whole and the console's own say it alike: both are read in the person's language.
      workspace: {
        ...RULES.workspace,
        body: "# Rules. Write what people read in {language}.",
        own: "# Rules. Write what people read in {language}.",
      },
    };
    const { cli } = fakeConsole({
      [`GET ${IN}/rules`]: { body: ruled },
      "GET /api/v1/me": { body: { ...ME, language: "ko" } },
    });
    const h = await cli("rules");
    expect(h.out()).toContain("Write what people read in Korean.");
    expect(h.out()).not.toContain("{language}");
    const asJson = await cli("rules --json");
    expect(JSON.parse(asJson.out()).workspace.body).toContain("in Korean.");
    // No language yet: the task's, as the people of the board wrote it.
    const unchosen = await fakeConsole({
      [`GET ${IN}/rules`]: { body: ruled },
      "GET /api/v1/me": { body: ME },
    }).cli("rules");
    expect(unchosen.out()).toContain("in the language the task is written in.");
  });

  it("reads the rules that hold, writes what a project or the organization adds, and puts it away", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/rules": { body: RULES.workspace },
      "GET /api/v1/me": { body: ME },
      [`PUT ${IN}/docs/rules`]: { body: { ...RULES_DOC, version: 3 } },
      "PUT /api/v1/rules": {
        body: {
          source: "written",
          body: `${RULES.workspace.body}\n\n# What this organization adds\n\n# Ours`,
          page: { ...RULES_PAGE, version: 1 },
          own: RULES.workspace.own,
          added: { body: "# Ours", page: { ...RULES_PAGE, version: 1 } },
        },
      },
      "POST /api/v1/rules/archive": { body: RULES.workspace },
      [`POST ${IN}/docs/rules/archive`]: { body: { ...RULES_DOC, archivedAt: WHEN } },
    });
    const h = await cli("rules");
    expect(h.out()).toContain("The console's rules, which always hold:");
    expect(h.out()).toContain("Read these.");
    expect(h.out()).toContain("What this project adds (v2, by alice; ");
    expect(h.out()).toContain("Ask before pushing.");
    // The first line says which parts follow, and carries the mark a later take names.
    expect(h.out()).toMatch(
      /^Rules [0-9a-f]{8}: what this project adds, then the console's\. Where they differ, the earlier holds\. Once read, a take in this session leaves them out: console take <number> --rules [0-9a-f]{8}\n/,
    );
    const ruled = await cli("rules --json");
    expect(JSON.parse(ruled.out())).toMatchObject({
      ...RULES,
      mark: expect.stringMatching(/^[0-9a-f]{8}$/),
    });
    // Without a project named, the console's and what the organization adds, alone.
    const alone = await cli("rules", { env: UNBOUND });
    expect(alone.out()).toContain("Read these.");
    expect(alone.out()).not.toContain("this project");
    const written = await cli('rules write --body "# Ours"');
    expect(written.out()).toBe("Wrote what this project adds to the rules, version 3.\n");
    expect(calls.at(-1)?.body).toEqual({ title: "Rules", body: "# Ours" });
    const workspace = await cli('rules write --workspace --body "# Ours" --base 2');
    expect(workspace.out()).toBe("Wrote what this organization adds to the rules, version 1.\n");
    expect(calls.at(-1)?.body).toEqual({ body: "# Ours", baseVersion: 2 });
    await cli('rules write --body "# Ours" --base 0');
    expect(calls.at(-1)?.body).toEqual({ title: "Rules", body: "# Ours", baseVersion: 0 });
    const away = await cli("rules write none --workspace");
    expect(away.out()).toBe(
      "What this organization adds to the rules is put away: the console's stand alone.\n",
    );
    const projectAway = await cli("rules write none");
    expect(projectAway.out()).toBe(
      "What this project adds to the rules is put away: it adds nothing now.\n",
    );
    await refuses("rules write", "none to put what was added away");
    await refuses("rules write --body x --base zero", "Not a version number: zero");
  });

  describe("the project's pages", () => {
    const page = {
      id: "0199c4d8-0000-7000-8000-000000000060",
      path: "guides/onboarding",
      title: "Onboarding",
      version: 1,
      updatedBy: PERSON,
      plugin: null,
      agent: "Claude Code",
      archivedAt: null,
      createdAt: WHEN,
      updatedAt: WHEN,
      body: "# Welcome\n\nSee [the plan](plan).",
      createdBy: PERSON,
      links: [{ path: "plan", title: null }],
      backlinks: [{ kind: "task", id: TASK.id, path: null, number: 7, title: "Fix the parser" }],
      files: [],
    };
    const attached = {
      ...page,
      files: [
        {
          id: "0199c4d8-0000-7000-8000-000000000070",
          label: "the report",
          file: { name: "report.md", size: 12, contentType: "text/markdown", sha256: "ab" },
          addedBy: PERSON,
          agent: "Claude Code",
          createdAt: WHEN,
        },
      ],
    };
    const asked = () =>
      fakeConsole({
        [`GET ${IN}/docs`]: { body: { folder: "", folders: ["guides"], items: [] } },
        [`GET ${IN}/docs?folder=guides`]: {
          body: { folder: "guides", folders: [], items: [page] },
        },
        [`GET ${IN}/docs?q=welcome&archived=true`]: {
          body: { folder: "", folders: [], items: [page] },
        },
        [`GET ${IN}/docs/guides%2Fonboarding`]: { body: page },
        [`GET ${IN}/docs/guides%2Fnew-page`]: refusalOf(
          404,
          "document.not_found",
          "The page was not found.",
        ),
        [`GET ${IN}/docs/guides%2Fonboarding/versions`]: {
          body: {
            items: [
              {
                number: 1,
                title: "Onboarding",
                author: PERSON,
                agent: "Claude Code",
                createdAt: WHEN,
              },
            ],
          },
        },
        [`GET ${IN}/docs/guides%2Fonboarding/versions/1`]: {
          body: {
            number: 1,
            title: "Onboarding",
            author: PERSON,
            agent: null,
            createdAt: WHEN,
            body: "# Old",
          },
        },
        [`PUT ${IN}/docs/guides%2Fonboarding`]: { status: 201, body: page },
        [`GET ${IN}/docs?q=guides+card`]: { body: { folder: "", folders: [], items: [] } },
        [`GET ${IN}/docs?q=welcome+guide`]: { body: { folder: "", folders: [], items: [page] } },
        [`GET ${IN}/docs?q=guide+welcome`]: { body: { folder: "", folders: [], items: [page] } },
        [`GET ${IN}/docs?q=card`]: { body: { folder: "", folders: [], items: [] } },
        [`POST ${IN}/docs/guides%2Fonboarding/files`]: { status: 201, body: attached },
        [`POST ${IN}/docs/guides%2Fonboarding/archive`]: { body: { ...page, archivedAt: WHEN } },
        [`POST ${IN}/docs/guides%2Fonboarding/restore`]: { body: page },
      });

    it("are listed a folder at a time, with or without the slash a listing prints", async () => {
      const { cli } = asked();
      let h = await cli("docs");
      expect(h.out()).toBe("guides/\n");
      h = await cli("docs guides");
      expect(h.out()).toContain("guides/onboarding  Onboarding  (v1, by Claude Code for alice;");
      // A folder as the listing prints it, with its slash, is the same folder.
      h = await cli("docs guides/");
      expect(h.out()).toContain("guides/onboarding  Onboarding  (v1, by Claude Code for alice;");
    });

    it("say of a page listed as a folder, and of a folder read as a page, which it is and the line that reads it", async () => {
      const empty = (folder: string) => ({ body: { folder, folders: [], items: [] } });
      const { cli, refuses } = fakeConsole({
        [`GET ${IN}/docs?folder=guides`]: {
          body: { folder: "guides", folders: [], items: [page] },
        },
        [`GET ${IN}/docs?folder=guides%2Fonboarding`]: empty("guides/onboarding"),
        [`GET ${IN}/docs?folder=plans`]: empty("plans"),
        [`GET ${IN}/docs?folder=plans&archived=true`]: empty("plans"),
        [`GET ${IN}/docs/guides%2Fonboarding`]: { body: page },
        [`GET ${IN}/docs/guides`]: refusalOf(404, "document.not_found", "Not found."),
        [`GET ${IN}/docs/plans`]: refusalOf(404, "document.not_found", "Not found."),
      });
      expect((await cli("docs guides/onboarding")).out()).toBe(
        "guides/onboarding is a page and no folder: console doc guides/onboarding\n",
      );
      expect((await cli("docs plans")).out()).toBe(
        "Nothing is at plans, unless it was put away: console docs plans --archived. console docs lists what there is.\n",
      );
      expect((await cli("docs plans --archived")).out()).toBe(
        "Nothing is at plans, no folder and no page. console docs lists what there is.\n",
      );
      await refuses(
        "doc guides",
        "document.not_found: guides is a folder and no page: console docs guides",
        { exit: EXIT.failed },
      );
      await refuses("doc plans", "document.not_found: Not found.", { exit: EXIT.failed });
      // A path as a file's is typed is the page's: none can hold a slash at its ends, or a dot.
      for (const typed of ["/guides/onboarding", "guides/onboarding/", "guides/onboarding.md"]) {
        expect((await cli(["doc", typed])).out(), typed).toContain("guides/onboarding: Onboarding");
      }
      // For a script the answer stays the console's own.
      expect(JSON.parse((await cli("docs plans --json")).out())).toEqual(empty("plans").body);
    });

    it("are searched whole, every bare word of the search, and what was looked for is said where nothing is found (ADR-0179)", async () => {
      const { calls, cli, refuses } = asked();
      await cli("docs --search welcome --archived");
      expect(calls.at(-1)?.key).toBe(`GET ${IN}/docs?q=welcome&archived=true`);
      // A search is of every page, and every bare word is of it (ADR-0179): a second word typed
      // without quotes was read as a folder, which a search does not look at, and was dropped.
      await cli("docs --search welcome guide");
      expect(calls.at(-1)?.key).toBe(`GET ${IN}/docs?q=welcome+guide`);
      await cli("docs guide --search welcome");
      expect(calls.at(-1)?.key).toBe(`GET ${IN}/docs?q=guide+welcome`);
      // A search that finds nothing says what it looked for: a folder typed before the words is
      // a word of them, and the answer shows it.
      const nothing = await cli("docs guides --search card");
      expect(nothing.out()).toBe(
        'No pages: none holds every word of "guides card". A search is of every page of the project, whatever its folder, and fewer words find more.\n',
      );
      const one = await cli("docs --search card");
      expect(one.out()).toBe('No pages: none holds "card".\n');
      await refuses('docs --search " "', 'Say what to search for: console docs --search "<words>"');
      await refuses("docs guides notes", 'console docs --search "<words>"');
    });

    it("are read with what they refer to and what refers to them, a version at a time", async () => {
      const { cli, refuses } = asked();
      let h = await cli("doc guides/onboarding");
      expect(h.out()).toContain(
        "guides/onboarding: Onboarding\nversion 1, by Claude Code for alice at",
      );
      expect(h.out()).toContain("# Welcome");
      expect(h.out()).toContain("refers to:\n  plan  (no page there yet)");
      expect(h.out()).toContain("referred to by:\n  task #7  Fix the parser");
      h = await cli("doc guides/onboarding --versions");
      expect(h.out()).toContain("v1  Onboarding  (by Claude Code for alice;");
      h = await cli("doc guides/onboarding --version 1");
      expect(h.out()).toContain("# Old");
      await refuses("doc guides/onboarding --version x", "Not a version number: x");
    });

    it("are written over the version they were read at, a new one with its title", async () => {
      const { calls, cli, refuses } = asked();
      let h = await cli(
        'doc write guides/onboarding --title Onboarding --body "# Welcome" --base 1',
      );
      expect(h.out()).toContain("Wrote guides/onboarding (Onboarding), version 1; refers to plan");
      expect(calls.find((call) => call.key === `PUT ${IN}/docs/guides%2Fonboarding`)?.body).toEqual(
        {
          title: "Onboarding",
          body: "# Welcome",
          baseVersion: 1,
        },
      );
      // From none, for a page that is to be the first at its path: said as it is typed, and an
      // empty word is no number.
      await cli('doc write guides/onboarding --title First --body "# First" --base 0');
      expect(calls.at(-1)?.body).toEqual({ title: "First", body: "# First", baseVersion: 0 });
      for (const base of ["--base=-1", "--base=", "--base 1.5"]) {
        await refuses(
          `doc write guides/onboarding --title First --body x ${base}`,
          "Not a version number",
        );
      }
      // Without a title, the page keeps its own; a page that is not there yet needs one.
      await cli('doc write guides/onboarding --body "# Again"');
      h = await cli('doc write guides/new-page --body "# New"', { exit: EXIT.usage });
      expect(h.err()).toContain("Say its title");
      await refuses("doc write guides/onboarding", "Say what the page is to say: --body");
    });

    it("take a file, and are archived and restored", async () => {
      const { cli } = asked();
      let h = await cli('doc attach guides/onboarding.md ./report.md --label "the report"', {
        readBytes: async () => new TextEncoder().encode("# The report"),
      });
      expect(h.out()).toContain(
        "Attached report.md (12 bytes) to guides/onboarding: 1 file on the page.",
      );
      h = await cli("doc archive guides/onboarding/");
      expect(h.out()).toContain("Archived guides/onboarding (Onboarding)");
      h = await cli("doc restore guides/onboarding");
      expect(h.out()).toContain("Restored guides/onboarding (Onboarding).");
    });
  });

  it.each(["doc archive ..", "doc restore ..", "doc .."])(
    "asks nothing for a page whose name is a step along an address: %s",
    async (words) => {
      // Sent, `doc archive ..` archived the project the page would be in.
      const { calls, refuses } = fakeConsole({});
      await refuses(
        words,
        /^request\.invalid: Nothing is named "\.\.", which an address reads as a step along its path\.\n$/,
        { exit: EXIT.failed },
      );
      expect(calls).toEqual([]);
    },
  );

  it("takes a page called by a form's word as a page, and a form's word with no command before it as none (ADR-0167)", async () => {
    const page = {
      id: "0199c4d8-0000-7000-8000-000000000061",
      path: "write",
      title: "How we write",
      version: 1,
      updatedBy: PERSON,
      plugin: null,
      agent: "Claude Code",
      archivedAt: null,
      createdAt: WHEN,
      updatedAt: WHEN,
      body: "Plainly.",
      createdBy: PERSON,
      links: [],
      backlinks: [],
      files: [],
    };
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/docs/write`]: { body: page },
      [`PUT ${IN}/docs/write`]: { status: 201, body: page },
      [`POST ${IN}/docs/write/archive`]: { body: { ...page, archivedAt: WHEN } },
      [`POST ${IN}/docs/write/restore`]: { body: page },
    });
    const ran = async (...args: string[]): Promise<string> => {
      const h = await cli(args);
      return h.out();
    };
    // A form's word where a command stands is no command, whatever follows it: nothing is
    // written, put away or brought back, and the console is asked nothing.
    for (const args of [
      ["write", "write", "--title", "How we write", "--body", "Plainly."],
      ["archive", "write"],
      ["restore", "write"],
    ]) {
      await refuses(
        args,
        new RegExp(`^Not a command: ${args[0]}\\. It is a form: doc ${args[0]}[,.]`),
      );
    }
    expect(calls).toEqual([]);
    // A form's word alone, or before a flag, is a page's path: the page called write is read.
    expect(await ran("doc", "write")).toContain("write: How we write\n");
    expect(JSON.parse(await ran("doc", "write", "--json"))).toMatchObject({ path: "write" });
    // With a path after it the word is the form, of the page named.
    expect(await ran("doc", "archive", "write")).toContain("Archived write (How we write)");
    expect(await ran("doc", "restore", "write")).toBe("Restored write (How we write).\n");
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/docs/write`,
      `GET ${IN}/docs/write`,
      `POST ${IN}/docs/write/archive`,
      `POST ${IN}/docs/write/restore`,
    ]);
    // A form's flags stand before its path as well as after it: the word is the form wherever
    // more follows it than a read of one page takes.
    const before = calls.length;
    expect(
      await ran("doc", "write", "--title", "How we write", "write", "--body", "Plainly."),
    ).toContain("Wrote write (How we write), version 1");
    expect(await ran("doc", "archive", "--project", "web", "write")).toContain(
      "Archived write (How we write)",
    );
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      `PUT ${IN}/docs/write`,
      `POST ${IN}/docs/write/archive`,
    ]);
    // A form whose path was forgotten says so in its own words, and asks the console nothing.
    const forgotten = await cli("doc write --body Plainly.", { exit: EXIT.usage });
    expect(forgotten.err()).toBe(
      'Say which page: console doc write <path> --title "<title>" --body <markdown>|--file <path>\n',
    );
    expect(calls).toHaveLength(before + 2);
  });
});
