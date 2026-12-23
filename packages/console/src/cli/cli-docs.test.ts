import { describe, expect, it } from "vitest";
import { EXIT, runCli } from "./cli.js";
import { ME, PERSON, RULES, RULES_DOC, RULES_PAGE, TASK, WHEN } from "./testing/board.js";
import { fakeConsole, harness, IN, ORIGIN, SIGNED_IN } from "./testing/cli.js";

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
    const { fetch } = fakeConsole({
      [`GET ${IN}/rules`]: { body: ruled },
      "GET /api/v1/me": { body: { ...ME, language: "ko" } },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("Write what people read in Korean.");
    expect(h.out()).not.toContain("{language}");
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out()).workspace.body).toContain("in Korean.");
    // No language yet: the task's, as the people of the board wrote it.
    const unchosen = harness({
      fetch: fakeConsole({ [`GET ${IN}/rules`]: { body: ruled }, "GET /api/v1/me": { body: ME } })
        .fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["rules"], unchosen.io)).toBe(EXIT.ok);
    expect(unchosen.out()).toContain("in the language the task is written in.");
  });

  it("reads the rules that hold, writes what a project or the organization adds, and puts it away", async () => {
    const { fetch, calls } = fakeConsole({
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
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("The console's rules, which always hold:");
    expect(h.out()).toContain("Read these.");
    expect(h.out()).toContain("What this project adds (v2, by alice; ");
    expect(h.out()).toContain("Ask before pushing.");
    // The first line says which parts follow, and carries the mark a later take names.
    expect(h.out()).toMatch(
      /^Rules [0-9a-f]{8}: this project's additions first \(\d+ characters\), then the console's \(\d+ characters\), the earlier holding where they differ; the organization adds nothing\. Now that they are read, a take in this session leaves them out: console take <number> --rules [0-9a-f]{8}\n/,
    );
    const ruled = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "--json"], ruled.io)).toBe(EXIT.ok);
    expect(JSON.parse(ruled.out())).toMatchObject({
      ...RULES,
      mark: expect.stringMatching(/^[0-9a-f]{8}$/),
    });
    // Without a project named, the console's and what the organization adds, alone.
    const alone = harness({ fetch, env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" } });
    expect(await runCli(["rules"], alone.io)).toBe(EXIT.ok);
    expect(alone.out()).toContain("Read these.");
    expect(alone.out()).not.toContain("this project");
    const written = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "write", "--body", "# Ours"], written.io)).toBe(EXIT.ok);
    expect(written.out()).toBe("Wrote what this project adds to the rules, version 3.\n");
    expect(calls.at(-1)?.body).toEqual({ title: "Rules", body: "# Ours" });
    const workspace = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["rules", "write", "--workspace", "--body", "# Ours", "--base", "2"],
        workspace.io,
      ),
    ).toBe(EXIT.ok);
    expect(workspace.out()).toBe("Wrote what this organization adds to the rules, version 1.\n");
    expect(calls.at(-1)?.body).toEqual({ body: "# Ours", baseVersion: 2 });
    const away = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "write", "none", "--workspace"], away.io)).toBe(EXIT.ok);
    expect(away.out()).toBe(
      "What this organization adds to the rules is put away: the console's stand alone.\n",
    );
    const projectAway = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "write", "none"], projectAway.io)).toBe(EXIT.ok);
    expect(projectAway.out()).toBe(
      "What this project adds to the rules is put away: it adds nothing now.\n",
    );
    const nothing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "write"], nothing.io)).toBe(EXIT.usage);
    expect(nothing.err()).toContain("none to put what was added away");
    const odd = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "write", "--body", "x", "--base", "zero"], odd.io)).toBe(
      EXIT.usage,
    );
  });

  it("lists, reads, writes, attaches to, archives and restores the project's pages", async () => {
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
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/docs`]: { body: { folder: "", folders: ["guides"], items: [] } },
      [`GET ${IN}/docs?folder=guides`]: { body: { folder: "guides", folders: [], items: [page] } },
      [`GET ${IN}/docs?q=welcome&archived=true`]: {
        body: { folder: "", folders: [], items: [page] },
      },
      [`GET ${IN}/docs/guides%2Fonboarding`]: { body: page },
      [`GET ${IN}/docs/guides%2Fnew-page`]: {
        status: 404,
        body: { error: { code: "document.not_found", message: "The page was not found." } },
      },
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
    const h = harness({
      fetch,
      env: SIGNED_IN,
      readBytes: async () => new TextEncoder().encode("# The report"),
    });
    expect(await runCli(["docs"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toBe("guides/\n");
    expect(await runCli(["docs", "guides"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("guides/onboarding  Onboarding  (v1, by Claude Code for alice;");
    // A folder as the listing prints it, with its slash, is the same folder.
    expect(await runCli(["docs", "guides/"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("guides/onboarding  Onboarding  (v1, by Claude Code for alice;");
    expect(await runCli(["docs", "--search", "welcome", "--archived"], h.io)).toBe(EXIT.ok);
    // A search is of every page, and every bare word is of it (ADR-0179): a second word typed
    // without quotes was read as a folder, which a search does not look at, and was dropped.
    const searching = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["docs", "--search", "welcome", "guide"], searching.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/docs?q=welcome+guide`);
    expect(await runCli(["docs", "guide", "--search", "welcome"], searching.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/docs?q=guide+welcome`);
    // A search that finds nothing says what it looked for: a folder typed before the words is
    // a word of them, and the answer shows it.
    const nothing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["docs", "guides", "--search", "card"], nothing.io)).toBe(EXIT.ok);
    expect(nothing.out()).toBe(
      'No pages: none holds every word of "guides card". A search is of every page of the project, whatever its folder, and fewer words find more.\n',
    );
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["docs", "--search", "card"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toBe('No pages: none holds "card".\n');
    const blank = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["docs", "--search", " "], blank.io)).toBe(EXIT.usage);
    expect(blank.err()).toContain('Say what to search for: console docs --search "<words>"');
    const two = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["docs", "guides", "notes"], two.io)).toBe(EXIT.usage);
    expect(two.err()).toContain('console docs --search "<words>"');
    expect(await runCli(["doc", "guides/onboarding"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(
      "guides/onboarding: Onboarding\nversion 1, by Claude Code for alice at",
    );
    expect(h.out()).toContain("# Welcome");
    expect(h.out()).toContain("refers to:\n  plan  (no page there yet)");
    expect(h.out()).toContain("referred to by:\n  task #7  Fix the parser");
    expect(await runCli(["doc", "guides/onboarding", "--versions"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("v1  Onboarding  (by Claude Code for alice;");
    expect(await runCli(["doc", "guides/onboarding", "--version", "1"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("# Old");
    expect(await runCli(["doc", "guides/onboarding", "--version", "x"], h.io)).toBe(EXIT.usage);

    expect(
      await runCli(
        [
          "doc",
          "write",
          "guides/onboarding",
          "--title",
          "Onboarding",
          "--body",
          "# Welcome",
          "--base",
          "1",
        ],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(h.out()).toContain("Wrote guides/onboarding (Onboarding), version 1; refers to plan");
    expect(calls.find((call) => call.key === `PUT ${IN}/docs/guides%2Fonboarding`)?.body).toEqual({
      title: "Onboarding",
      body: "# Welcome",
      baseVersion: 1,
    });
    // Without a title, the page keeps its own; a page that is not there yet needs one.
    expect(await runCli(["doc", "write", "guides/onboarding", "--body", "# Again"], h.io)).toBe(
      EXIT.ok,
    );
    expect(await runCli(["doc", "write", "guides/new-page", "--body", "# New"], h.io)).toBe(
      EXIT.usage,
    );
    expect(h.err()).toContain("Say its title");
    expect(await runCli(["doc", "write", "guides/onboarding"], h.io)).toBe(EXIT.usage);

    expect(
      await runCli(
        ["doc", "attach", "guides/onboarding", "./report.md", "--label", "the report"],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(h.out()).toContain(
      "Attached report.md (12 bytes) to guides/onboarding: 1 file on the page.",
    );
    expect(await runCli(["doc", "archive", "guides/onboarding"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("Archived guides/onboarding (Onboarding)");
    expect(await runCli(["doc", "restore", "guides/onboarding"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("Restored guides/onboarding (Onboarding).");
  });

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
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/docs/write`]: { body: page },
      [`PUT ${IN}/docs/write`]: { status: 201, body: page },
      [`POST ${IN}/docs/write/archive`]: { body: { ...page, archivedAt: WHEN } },
      [`POST ${IN}/docs/write/restore`]: { body: page },
    });
    const ran = async (...args: string[]): Promise<string> => {
      const h = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, h.io), args.join(" ")).toBe(EXIT.ok);
      return h.out();
    };
    // A form's word where a command stands is no command, whatever follows it: nothing is
    // written, put away or brought back, and the console is asked nothing.
    for (const args of [
      ["write", "write", "--title", "How we write", "--body", "Plainly."],
      ["archive", "write"],
      ["restore", "write"],
    ]) {
      const h = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, h.io), args.join(" ")).toBe(EXIT.usage);
      expect(h.out()).toBe("");
      expect(h.err()).toMatch(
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
    const forgotten = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["doc", "write", "--body", "Plainly."], forgotten.io)).toBe(EXIT.usage);
    expect(forgotten.err()).toBe(
      'Say which page: console doc write <path> --title "<title>" --body <markdown>|--file <path>\nIts forms and flags: console help doc write\n',
    );
    expect(calls).toHaveLength(before + 2);
  });
});
